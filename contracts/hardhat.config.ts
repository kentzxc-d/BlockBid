import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../web/.env.local") });

const pk = (process.env.PRIVATE_KEY || process.env.ADMIN_PRIVATE_KEY)?.replace(/['"]/g, '').trim();
const privateKey = pk ? (pk.startsWith("0x") ? pk : "0x" + pk) : "0x0000000000000000000000000000000000000000000000000000000000000000";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      evmVersion: "cancun",
      optimizer: {
        enabled: true,
        runs: 200
      }
    }
  },
  networks: {
    hardhat: {
      accounts: {
        count: 30
      }
    },
    localhost: {
      url: "http://127.0.0.1:8545"
    },
    polygonAmoy: {
      url: process.env.POLYGON_AMOY_RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "https://rpc-amoy.polygon.technology/",
      accounts: pk ? [privateKey] : [],
      chainId: 80002
    }
  },
  etherscan: {
    apiKey: {
      polygonAmoy: process.env.POLYGONSCAN_API_KEY || ""
    },
    customChains: [
      {
        network: "polygonAmoy",
        chainId: 80002,
        urls: {
          apiURL: "https://api-amoy.polygonscan.com/api",
          browserURL: "https://amoy.polygonscan.com/"
        }
      }
    ]
  }
};

export default config;
