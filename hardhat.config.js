require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");

const rawPrivateKey = process.env.PRIVATE_KEY || "";
const normalizedPrivateKey = rawPrivateKey
  ? (rawPrivateKey.startsWith("0x") ? rawPrivateKey : `0x${rawPrivateKey}`)
  : "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 100000
      }
    }
  },
  paths: {
    sources: "./src",
    cache: "./cache-hardhat",
    artifacts: "./artifacts"
  },
  networks: {
    monadTestnet: {
      url: process.env.MONAD_RPC || "https://testnet-rpc.monad.xyz",
      accounts: normalizedPrivateKey ? [normalizedPrivateKey] : []
    }
  }
};
