const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  const contract = await hre.ethers.deployContract("ParallelLife");
  await contract.waitForDeployment();

  const deployedAddress = await contract.getAddress();
  console.log("ParallelLife deployed to:", deployedAddress);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
