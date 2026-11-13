import { polygonAmoy, hardhat } from "viem/chains";

export const activeChain =
  process.env.NEXT_PUBLIC_CHAIN === 'localhost' || process.env.NEXT_PUBLIC_CHAIN === 'hardhat'
    ? hardhat
    : polygonAmoy;
