// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ParallelLife} from "../src/ParallelLife.sol";

contract ParallelLifeTest is Test {
    ParallelLife internal life;

    function setUp() external {
        life = new ParallelLife();
    }

    function testToggleCellFlipsState() external {
        assertEq(life.grid(0), 0);
        life.toggleCell(0);
        assertEq(life.grid(0), 1);
        life.toggleCell(0);
        assertEq(life.grid(0), 0);
    }

    function testBlinkerEvolves() external {
        // Vertical blinker at x=10, y=9/10/11
        life.toggleCell((10 * 32) + 9);
        life.toggleCell((10 * 32) + 10);
        life.toggleCell((10 * 32) + 11);

        life.computeStep();

        // Horizontal blinker at y=10, x=9/10/11
        assertEq(life.grid((9 * 32) + 10), 1);
        assertEq(life.grid((10 * 32) + 10), 1);
        assertEq(life.grid((11 * 32) + 10), 1);

        // Ends should be dead
        assertEq(life.grid((10 * 32) + 9), 0);
        assertEq(life.grid((10 * 32) + 11), 0);
    }
}
