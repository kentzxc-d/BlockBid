import { ethers } from "hardhat";

async function getDynamicFeeOverrides() {
  const feeData = await ethers.provider.getFeeData();
  const minPriority = ethers.parseUnits("40", "gwei");
  const minMaxFee = ethers.parseUnits("120", "gwei");

  const suggestedPriority = feeData.maxPriorityFeePerGas ? (feeData.maxPriorityFeePerGas * 15n) / 10n : minPriority;
  const maxPriorityFeePerGas = suggestedPriority > minPriority ? suggestedPriority : minPriority;

  const suggestedBase = feeData.gasPrice ? feeData.gasPrice * 2n : minMaxFee;
  const suggestedMax = feeData.maxFeePerGas ? feeData.maxFeePerGas * 2n : minMaxFee;
  let maxFeePerGas = suggestedBase > suggestedMax ? suggestedBase : suggestedMax;
  if (maxFeePerGas < minMaxFee) maxFeePerGas = minMaxFee;
  if (maxFeePerGas <= maxPriorityFeePerGas) maxFeePerGas = maxPriorityFeePerGas + ethers.parseUnits("40", "gwei");

  return { maxFeePerGas, maxPriorityFeePerGas };
}

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying contracts with the account:", deployer.address);

  let nextNonce = await ethers.provider.getTransactionCount(deployer.address, "latest");
  const feeOverrides = await getDynamicFeeOverrides();
  console.log(
    "Using nonce:", nextNonce,
    "| maxPriorityFeePerGas (gwei):", ethers.formatUnits(feeOverrides.maxPriorityFeePerGas, "gwei"),
    "| maxFeePerGas (gwei):", ethers.formatUnits(feeOverrides.maxFeePerGas, "gwei")
  );

  // 1. Deploy BlockBidToken (PHPB)
  const BlockBidToken = await ethers.getContractFactory("BlockBidToken");
  const token = await BlockBidToken.deploy({ ...feeOverrides, nonce: nextNonce++ });
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log("BlockBidToken (PHPB) deployed to:", tokenAddress);

  // 2. Deploy hardened BlockBid Escrow
  const BlockBid = await ethers.getContractFactory("BlockBid");
  const blockBid = await BlockBid.deploy(tokenAddress, { ...feeOverrides, nonce: nextNonce++ });
  await blockBid.waitForDeployment();
  const blockBidAddress = await blockBid.getAddress();
  console.log("BlockBid Escrow deployed to:", blockBidAddress);

  // 3. Deploy VerifiedBadge (SBT)
  const VerifiedBadge = await ethers.getContractFactory("VerifiedBadge");
  const badge = await VerifiedBadge.deploy(deployer.address, { ...feeOverrides, nonce: nextNonce++ });
  await badge.waitForDeployment();
  const badgeAddress = await badge.getAddress();
  console.log("VerifiedBadge (SBT) deployed to:", badgeAddress);

  console.log("\n=== DEPLOYMENT SUMMARY ===");
  console.log(`NEXT_PUBLIC_PHPB_ADDRESS=${tokenAddress}`);
  console.log(`NEXT_PUBLIC_CONTRACT_ADDRESS=${blockBidAddress}`);
  console.log(`NEXT_PUBLIC_VERIFIED_BADGE_ADDRESS=${badgeAddress}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
