// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {ParallelLife} from "../src/ParallelLife.sol";

contract DeployParallelLife is Script {
    function run() external returns (ParallelLife deployed) {
        vm.startBroadcast();
        deployed = new ParallelLife();
        vm.stopBroadcast();
    }
}
