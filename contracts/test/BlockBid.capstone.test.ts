import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";

describe("BlockBid Capstone Test Suite", function () {
  async function deployBlockBidFixture() {
    const [owner, sup001, sup002, sup003, sup004] = await ethers.getSigners();

    const TokenFactory = await ethers.getContractFactory("BlockBidToken");
    const token = await TokenFactory.deploy();
    await token.waitForDeployment();
    const tokenAddress = await token.getAddress();

    const BlockBidFactory = await ethers.getContractFactory("BlockBid");
    const blockBid = await BlockBidFactory.deploy(tokenAddress);
    await blockBid.waitForDeployment();
    const blockBidAddress = await blockBid.getAddress();

    const INITIAL_BALANCE = ethers.parseEther("100000");

    // Mint 100,000 PHPB to sup001, sup002, sup003, sup004
    await token.mint(sup001.address, INITIAL_BALANCE);
    await token.mint(sup002.address, INITIAL_BALANCE);
    await token.mint(sup003.address, INITIAL_BALANCE);
    await token.mint(sup004.address, INITIAL_BALANCE);

    // Approve BlockBid contract to transfer tokens on behalf of suppliers
    await token.connect(sup001).approve(blockBidAddress, ethers.MaxUint256);
    await token.connect(sup002).approve(blockBidAddress, ethers.MaxUint256);
    await token.connect(sup003).approve(blockBidAddress, ethers.MaxUint256);
    await token.connect(sup004).approve(blockBidAddress, ethers.MaxUint256);

    return {
      token,
      blockBid,
      owner,
      sup001,
      sup002,
      sup003,
      sup004,
      tokenAddress,
      blockBidAddress,
      INITIAL_BALANCE,
    };
  }

  it("[TC-PW-05] locks exact 1% PHPB bid bond (25,000 PHPB) and emits BidCommitted", async function () {
    const { token, blockBid, sup001, blockBidAddress, INITIAL_BALANCE } =
      await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-001";
    const bidHash = ethers.keccak256(ethers.toUtf8Bytes("bid-payload-sup001"));
    const bondAmount = ethers.parseEther("25000"); // 1% of 2,500,000 PHPB

    // Verify initial balance
    expect(await token.balanceOf(sup001.address)).to.equal(INITIAL_BALANCE);
    expect(await token.balanceOf(blockBidAddress)).to.equal(0n);

    // Commit bid and check event emission
    await expect(
      blockBid.connect(sup001).commitBid(acquisitionId, bidHash, bondAmount)
    )
      .to.emit(blockBid, "BidCommitted")
      .withArgs(acquisitionId, sup001.address, bidHash, bondAmount, anyValue);

    // Verify on-chain state & exact balances
    const expectedRemaining = INITIAL_BALANCE - bondAmount; // 75,000 PHPB
    expect(await token.balanceOf(sup001.address)).to.equal(expectedRemaining);
    expect(await token.balanceOf(blockBidAddress)).to.equal(bondAmount);
    expect(await blockBid.lockedBonds(acquisitionId, sup001.address)).to.equal(
      bondAmount
    );
    expect(await blockBid.hasBid(acquisitionId, sup001.address)).to.be.true;
    expect(
      await blockBid.acquisitionBids(acquisitionId, sup001.address)
    ).to.equal(bidHash);
  });

  it("[TC-PW-07] finalizeAward refunds loser and confirmDelivery emits PaymentGuaranteeIssued", async function () {
    const { token, blockBid, owner, sup001, sup002, INITIAL_BALANCE } =
      await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-002";
    const winHash = ethers.keccak256(ethers.toUtf8Bytes("winning-bid-sup001"));
    const loseHash = ethers.keccak256(ethers.toUtf8Bytes("losing-bid-sup002"));
    const bondAmount = ethers.parseEther("25000");

    // Both suppliers commit bids for PRJ-002
    await blockBid.connect(sup001).commitBid(acquisitionId, winHash, bondAmount);
    await blockBid.connect(sup002).commitBid(acquisitionId, loseHash, bondAmount);

    expect(await token.balanceOf(sup001.address)).to.equal(
      INITIAL_BALANCE - bondAmount
    );
    expect(await token.balanceOf(sup002.address)).to.equal(
      INITIAL_BALANCE - bondAmount
    );

    // finalizeAward by ICT Head (owner) awards sup001 and auto-refunds loser sup002
    await expect(
      blockBid.connect(owner).finalizeAward(acquisitionId, sup001.address, winHash)
    )
      .to.emit(blockBid, "BidBondRefunded")
      .withArgs(acquisitionId, sup002.address, bondAmount, anyValue)
      .and.to.emit(blockBid, "AwardFinalized")
      .withArgs(acquisitionId, sup001.address, winHash, anyValue);

    // Verify loser was refunded completely
    expect(await token.balanceOf(sup002.address)).to.equal(INITIAL_BALANCE);
    expect(await blockBid.lockedBonds(acquisitionId, sup002.address)).to.equal(0n);

    // Verify winner's bond remains locked in contract
    expect(await token.balanceOf(sup001.address)).to.equal(
      INITIAL_BALANCE - bondAmount
    );
    expect(await blockBid.lockedBonds(acquisitionId, sup001.address)).to.equal(
      bondAmount
    );
    expect(await blockBid.acquisitionWinners(acquisitionId)).to.equal(
      sup001.address
    );

    // confirmDelivery by ICT Head emits PaymentGuaranteeIssued voucher
    await expect(blockBid.connect(owner).confirmDelivery(acquisitionId))
      .to.emit(blockBid, "PaymentGuaranteeIssued")
      .withArgs(acquisitionId, sup001.address, anyValue);

    expect(await blockBid.deliveryConfirmed(acquisitionId)).to.be.true;
  });

  it("[TC-TXN-01] rejects second parallel/sequential bid bond lock exceeding 100,000 PHPB balance", async function () {
    const { token, blockBid, sup003, INITIAL_BALANCE } =
      await loadFixture(deployBlockBidFixture);

    const prj6 = "PRJ-006";
    const prj7 = "PRJ-007";
    const hash6 = ethers.keccak256(ethers.toUtf8Bytes("bid-payload-prj6"));
    const hash7 = ethers.keccak256(ethers.toUtf8Bytes("bid-payload-prj7"));
    const bond80k = ethers.parseEther("80000");
    const bond50k = ethers.parseEther("50000");

    // Initial sup003 balance is 100,000 PHPB
    expect(await token.balanceOf(sup003.address)).to.equal(INITIAL_BALANCE);

    // Parallel attempt: 80,000 PHPB + 50,000 PHPB = 130,000 PHPB > 100,000 PHPB
    const results = await Promise.allSettled([
      blockBid.connect(sup003).commitBid(prj6, hash6, bond80k),
      blockBid.connect(sup003).commitBid(prj7, hash7, bond50k),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    // Exactly one fulfilled, one rejected due to insufficient PHPB balance
    expect(fulfilled.length).to.equal(1);
    expect(rejected.length).to.equal(1);

    // Inclusion order under concurrent submission is non-deterministic: derive assertions from winner
    const prj6Won = results[0].status === "fulfilled";
    expect(results[1].status).to.equal(prj6Won ? "rejected" : "fulfilled");

    // Final balance matches whichever tx committed first (20,000 PHPB if 80k won, 50,000 PHPB if 50k won)
    expect(await token.balanceOf(sup003.address)).to.equal(
      prj6Won ? ethers.parseEther("20000") : ethers.parseEther("50000")
    );

    const lockedPrj6 = await blockBid.lockedBonds(prj6, sup003.address);
    const lockedPrj7 = await blockBid.lockedBonds(prj7, sup003.address);
    expect(lockedPrj6).to.equal(prj6Won ? bond80k : 0n);
    expect(lockedPrj7).to.equal(prj6Won ? 0n : bond50k);
    expect(lockedPrj6 + lockedPrj7 <= ethers.parseEther("100000")).to.be.true;
    expect(await blockBid.hasBid(prj6, sup003.address)).to.equal(prj6Won);
    expect(await blockBid.hasBid(prj7, sup003.address)).to.equal(!prj6Won);
  });

  it("[TC-TXN-02] allows simultaneous bid bond locks when total bond <= 100,000 PHPB balance", async function () {
    const { token, blockBid, sup004, INITIAL_BALANCE } =
      await loadFixture(deployBlockBidFixture);

    const prj8 = "PRJ-008";
    const prj9 = "PRJ-009";
    const hash8 = ethers.keccak256(ethers.toUtf8Bytes("bid-payload-prj8"));
    const hash9 = ethers.keccak256(ethers.toUtf8Bytes("bid-payload-prj9"));
    const bond40k = ethers.parseEther("40000");
    const bond30k = ethers.parseEther("30000");

    // Initial balance is 100,000 PHPB
    expect(await token.balanceOf(sup004.address)).to.equal(INITIAL_BALANCE);

    // Simultaneous submission: 40k + 30k = 70k <= 100,000 PHPB
    const results = await Promise.allSettled([
      blockBid.connect(sup004).commitBid(prj8, hash8, bond40k),
      blockBid.connect(sup004).commitBid(prj9, hash9, bond30k),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    // Both must succeed
    expect(fulfilled.length).to.equal(2);
    expect(rejected.length).to.equal(0);

    // Both bonds locked properly
    expect(await blockBid.lockedBonds(prj8, sup004.address)).to.equal(bond40k);
    expect(await blockBid.lockedBonds(prj9, sup004.address)).to.equal(bond30k);

    const totalLocked =
      (await blockBid.lockedBonds(prj8, sup004.address)) +
      (await blockBid.lockedBonds(prj9, sup004.address));
    expect(totalLocked).to.equal(ethers.parseEther("70000"));

    // Remaining balance is exactly 30,000 PHPB
    expect(await token.balanceOf(sup004.address)).to.equal(
      ethers.parseEther("30000")
    );
  });

  it("[TC-TXN-03] prevents duplicate commitBid by same supplier and duplicate finalizeAward on same project", async function () {
    const { blockBid, owner, sup001, sup002 } =
      await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-010";
    const hash1 = ethers.keccak256(ethers.toUtf8Bytes("bid-1-sup001"));
    const hash2 = ethers.keccak256(ethers.toUtf8Bytes("bid-2-sup001"));
    const bondAmount = ethers.parseEther("20000");

    // 1. First commitBid succeeds
    await blockBid.connect(sup001).commitBid(acquisitionId, hash1, bondAmount);

    // Duplicate commitBid by same supplier on same project reverts
    await expect(
      blockBid.connect(sup001).commitBid(acquisitionId, hash2, bondAmount)
    ).to.be.revertedWith("Already bid on this acquisition");

    // 2. ICT Head finalizes award for PRJ-010
    await blockBid
      .connect(owner)
      .finalizeAward(acquisitionId, sup001.address, hash1);

    // Duplicate finalizeAward on already-awarded project reverts
    await expect(
      blockBid
        .connect(owner)
        .finalizeAward(acquisitionId, sup001.address, hash1)
    ).to.be.revertedWith("Acquisition already awarded");

    // Late commitBid after award finalized also reverts
    const hashLate = ethers.keccak256(ethers.toUtf8Bytes("bid-late-sup002"));
    await expect(
      blockBid.connect(sup002).commitBid(acquisitionId, hashLate, bondAmount)
    ).to.be.revertedWith("Acquisition already awarded");
  });
});
