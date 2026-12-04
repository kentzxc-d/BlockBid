import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, setBalance } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";

describe("BlockBid Security Hardening Test Suite", function () {
  const INITIAL_BALANCE = ethers.parseEther("100000");

  async function deployBlockBidFixture() {
    const [owner, sup1, sup2, sup3] = await ethers.getSigners();

    const TokenFactory = await ethers.getContractFactory("BlockBidToken");
    const token = await TokenFactory.deploy();
    await token.waitForDeployment();
    const tokenAddress = await token.getAddress();

    const BlockBidFactory = await ethers.getContractFactory("BlockBid");
    const blockBid = await BlockBidFactory.deploy(tokenAddress);
    await blockBid.waitForDeployment();
    const blockBidAddress = await blockBid.getAddress();

    for (const sup of [sup1, sup2, sup3]) {
      await token.mint(sup.address, INITIAL_BALANCE);
      await token.connect(sup).approve(blockBidAddress, ethers.MaxUint256);
    }

    return {
      token,
      blockBid,
      owner,
      sup1,
      sup2,
      sup3,
      tokenAddress,
      blockBidAddress,
    };
  }

  it("reverts constructor when PHPB token address is zero", async function () {
    const BlockBidFactory = await ethers.getContractFactory("BlockBid");
    await expect(BlockBidFactory.deploy(ethers.ZeroAddress)).to.be.revertedWith(
      "Invalid token address"
    );
  });

  it("enforces bounds on setRefundLockDuration", async function () {
    const { blockBid, owner, sup1 } = await loadFixture(deployBlockBidFixture);

    await expect(blockBid.connect(owner).setRefundLockDuration(0)).to.be.revertedWith(
      "Refund lock duration out of bounds"
    );
    await expect(
      blockBid.connect(owner).setRefundLockDuration(366 * 86400)
    ).to.be.revertedWith("Refund lock duration out of bounds");

    await expect(
      blockBid.connect(sup1).setRefundLockDuration(30 * 86400)
    ).to.be.reverted;

    await blockBid.connect(owner).setRefundLockDuration(30 * 86400);
    expect(await blockBid.refundLockDuration()).to.equal(30n * 86400n);
  });

  it("rejects 1-wei bond bypass and enforces minBondAmount", async function () {
    const { blockBid, owner, sup1 } = await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-MIN-BOND";
    const bidHash = ethers.keccak256(ethers.toUtf8Bytes("bid-min-bond"));

    expect(await blockBid.minBondAmount()).to.equal(ethers.parseEther("1"));

    await expect(
      blockBid.connect(sup1).commitBid(acquisitionId, bidHash, 1n)
    ).to.be.revertedWith("Bond below minimum");

    await expect(blockBid.connect(owner).setMinBondAmount(0)).to.be.reverted;

    await expect(
      blockBid.connect(sup1).commitBid(acquisitionId, bidHash, ethers.parseEther("1"))
    )
      .to.emit(blockBid, "BidCommitted")
      .withArgs(acquisitionId, sup1.address, bidHash, ethers.parseEther("1"), anyValue);
  });

  it("reverts finalizeAward when _winningBidHash does not match committed bidHash", async function () {
    const { blockBid, owner, sup1 } = await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-HASH-CHECK";
    const realHash = ethers.keccak256(ethers.toUtf8Bytes("real-bid-payload"));
    const forgedHash = ethers.keccak256(ethers.toUtf8Bytes("forged-bid-payload"));
    const bondAmount = ethers.parseEther("100");

    await blockBid.connect(sup1).commitBid(acquisitionId, realHash, bondAmount);

    await expect(
      blockBid.connect(owner).finalizeAward(acquisitionId, sup1.address, forgedHash)
    ).to.be.revertedWith("Winning bid hash mismatch");

    await expect(
      blockBid.connect(owner).finalizeAward(acquisitionId, sup1.address, "")
    ).to.be.revertedWith("Winning bid hash mismatch");
  });

  it("releases winner's locked PHPB bond on confirmDelivery", async function () {
    const { token, blockBid, owner, sup1, sup2, blockBidAddress } =
      await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-WINNER-BOND";
    const winHash = ethers.keccak256(ethers.toUtf8Bytes("win-bid"));
    const loseHash = ethers.keccak256(ethers.toUtf8Bytes("lose-bid"));
    const bondAmount = ethers.parseEther("25000");

    await blockBid.connect(sup1).commitBid(acquisitionId, winHash, bondAmount);
    await blockBid.connect(sup2).commitBid(acquisitionId, loseHash, bondAmount);

    await blockBid.connect(owner).finalizeAward(acquisitionId, sup1.address, winHash);

    // Winner's bond is still locked before delivery confirmation
    expect(await token.balanceOf(sup1.address)).to.equal(INITIAL_BALANCE - bondAmount);
    expect(await blockBid.lockedBonds(acquisitionId, sup1.address)).to.equal(bondAmount);

    await expect(blockBid.connect(owner).confirmDelivery(acquisitionId))
      .to.emit(blockBid, "BidBondRefunded")
      .withArgs(acquisitionId, sup1.address, bondAmount, anyValue)
      .and.to.emit(blockBid, "PaymentGuaranteeIssued")
      .withArgs(acquisitionId, sup1.address, anyValue);

    expect(await token.balanceOf(sup1.address)).to.equal(INITIAL_BALANCE);
    expect(await blockBid.lockedBonds(acquisitionId, sup1.address)).to.equal(0n);
    expect(await token.balanceOf(blockBidAddress)).to.equal(0n);
    expect(await blockBid.deliveryConfirmed(acquisitionId)).to.be.true;

    // Cannot confirm delivery twice
    await expect(
      blockBid.connect(owner).confirmDelivery(acquisitionId)
    ).to.be.revertedWith("Delivery already confirmed");
  });

  it("bounds finalizeAward auto-refund gas for 25 bidders and supports pull refunds for losers #21-#25", async function () {
    const { token, blockBid, owner, blockBidAddress } =
      await loadFixture(deployBlockBidFixture);

    const allSigners = await ethers.getSigners();
    const bidders = [];
    for (let i = 0; i < 25; i++) {
      if (i + 1 < allSigners.length) {
        bidders.push(allSigners[i + 1]);
      } else {
        const wallet = ethers.Wallet.createRandom(ethers.provider);
        await setBalance(wallet.address, ethers.parseEther("10"));
        bidders.push(wallet);
      }
    }

    const acquisitionId = "PRJ-SPAM-25";
    const bondAmount = ethers.parseEther("10");

    for (let i = 0; i < bidders.length; i++) {
      const bidder = bidders[i];
      if ((await token.balanceOf(bidder.address)) === 0n) {
        await token.mint(bidder.address, INITIAL_BALANCE);
      }
      await token.connect(bidder).approve(blockBidAddress, ethers.MaxUint256);
      const bidHash = ethers.keccak256(ethers.toUtf8Bytes(`bid-${i}`));
      await blockBid.connect(bidder).commitBid(acquisitionId, bidHash, bondAmount);
    }

    const winner = bidders[0];
    const winHash = ethers.keccak256(ethers.toUtf8Bytes("bid-0"));

    const tx = await blockBid
      .connect(owner)
      .finalizeAward(acquisitionId, winner.address, winHash);
    const receipt = await tx.wait();
    expect(receipt).to.not.be.null;
    const gasUsed = receipt!.gasUsed;
    console.log(`      finalizeAward gasUsed (25 bidders, capped at 20 auto-refunds): ${gasUsed.toString()}`);
    expect(gasUsed).to.be.lessThan(2_000_000n);

    // Bidders #2-#20 (indices 1..19) were auto-refunded
    for (let i = 1; i < 20; i++) {
      expect(await blockBid.lockedBonds(acquisitionId, bidders[i].address)).to.equal(0n);
      expect(await token.balanceOf(bidders[i].address)).to.equal(INITIAL_BALANCE);
    }

    // Losers #21-#25 (indices 20..24) still have locked bonds and claim via pull-refund
    for (let i = 20; i < 25; i++) {
      const loser = bidders[i];
      expect(await blockBid.lockedBonds(acquisitionId, loser.address)).to.equal(bondAmount);
      expect(await token.balanceOf(loser.address)).to.equal(INITIAL_BALANCE - bondAmount);

      await expect(blockBid.connect(loser).claimLoserRefund(acquisitionId))
        .to.emit(blockBid, "BidBondRefunded")
        .withArgs(acquisitionId, loser.address, bondAmount, anyValue);

      expect(await blockBid.lockedBonds(acquisitionId, loser.address)).to.equal(0n);
      expect(await token.balanceOf(loser.address)).to.equal(INITIAL_BALANCE);
    }

    // Double-claim reverts
    await expect(
      blockBid.connect(bidders[20]).claimLoserRefund(acquisitionId)
    ).to.be.revertedWith("No locked bond to refund");

    // Auto-refunded loser also cannot double-claim
    await expect(
      blockBid.connect(bidders[1]).claimLoserRefund(acquisitionId)
    ).to.be.revertedWith("No locked bond to refund");

    // Winner cannot call claimLoserRefund
    await expect(
      blockBid.connect(winner).claimLoserRefund(acquisitionId)
    ).to.be.reverted;
  });

  it("cancelAcquisition blocks new bids/award and enables pull-refunds for all bidders", async function () {
    const { token, blockBid, owner, sup1, sup2, sup3 } =
      await loadFixture(deployBlockBidFixture);

    const acquisitionId = "PRJ-CANCEL";
    const hash1 = ethers.keccak256(ethers.toUtf8Bytes("cancel-bid-1"));
    const hash2 = ethers.keccak256(ethers.toUtf8Bytes("cancel-bid-2"));
    const hash3 = ethers.keccak256(ethers.toUtf8Bytes("cancel-bid-3"));
    const bondAmount = ethers.parseEther("500");

    await blockBid.connect(sup1).commitBid(acquisitionId, hash1, bondAmount);
    await blockBid.connect(sup2).commitBid(acquisitionId, hash2, bondAmount);

    // Non-owner cannot cancel
    await expect(blockBid.connect(sup1).cancelAcquisition(acquisitionId)).to.be.reverted;

    await expect(blockBid.connect(owner).cancelAcquisition(acquisitionId))
      .to.emit(blockBid, "AcquisitionCancelled")
      .withArgs(acquisitionId, anyValue);

    expect(await blockBid.acquisitionCancelled(acquisitionId)).to.be.true;

    // Duplicate cancel reverts
    await expect(
      blockBid.connect(owner).cancelAcquisition(acquisitionId)
    ).to.be.revertedWith("Acquisition already cancelled");

    // New commitBid reverts
    await expect(
      blockBid.connect(sup3).commitBid(acquisitionId, hash3, bondAmount)
    ).to.be.revertedWith("Acquisition cancelled");

    // finalizeAward reverts
    await expect(
      blockBid.connect(owner).finalizeAward(acquisitionId, sup1.address, hash1)
    ).to.be.revertedWith("Acquisition cancelled");

    // All committed bidders can pull-refund
    await expect(blockBid.connect(sup1).claimLoserRefund(acquisitionId))
      .to.emit(blockBid, "BidBondRefunded")
      .withArgs(acquisitionId, sup1.address, bondAmount, anyValue);
    await expect(blockBid.connect(sup2).claimLoserRefund(acquisitionId))
      .to.emit(blockBid, "BidBondRefunded")
      .withArgs(acquisitionId, sup2.address, bondAmount, anyValue);

    expect(await token.balanceOf(sup1.address)).to.equal(INITIAL_BALANCE);
    expect(await token.balanceOf(sup2.address)).to.equal(INITIAL_BALANCE);
    expect(await blockBid.lockedBonds(acquisitionId, sup1.address)).to.equal(0n);
    expect(await blockBid.lockedBonds(acquisitionId, sup2.address)).to.equal(0n);

    // Double-claim reverts
    await expect(
      blockBid.connect(sup1).claimLoserRefund(acquisitionId)
    ).to.be.revertedWith("No locked bond to refund");
  });
});
