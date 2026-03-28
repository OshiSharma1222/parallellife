// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract ParallelLife {
    uint256 public constant WIDTH = 32;
    uint256 public constant HEIGHT = 32;
    uint256 public constant SIZE = WIDTH * HEIGHT;

    // cellId = x * 32 + y, 1 = alive, 0 = dead
    mapping(uint256 => uint8) public grid;
    // Temporary state written during computeStep
    mapping(uint256 => uint8) public staging;

    event CellUpdated(uint256 indexed cellId, uint8 state);
    event StepComputed();

    error CellOutOfBounds();

    function toggleCell(uint256 cellId) external {
        if (cellId >= SIZE) revert CellOutOfBounds();

        uint8 newState = grid[cellId] == 1 ? 0 : 1;
        grid[cellId] = newState;
        emit CellUpdated(cellId, newState);
    }

    function computeStep() external {
        uint256[16] memory currentWords = _snapshotGrid();
        uint256[16] memory nextWords;

        for (uint256 i = 0; i < SIZE; ++i) {
            uint8 neighbors = _countNeighborsPacked(i, currentWords);
            bool alive = ((currentWords[i >> 6] >> (i & 63)) & 1) == 1;

            if ((alive && (neighbors == 2 || neighbors == 3)) || (!alive && neighbors == 3)) {
                nextWords[i >> 6] |= (uint256(1) << (i & 63));
            }
        }

        // Stage all next-state values first.
        for (uint256 i = 0; i < SIZE; ++i) {
            uint8 newState = uint8((nextWords[i >> 6] >> (i & 63)) & 1);
            if (staging[i] != newState) {
                staging[i] = newState;
            }
        }

        // Then atomically commit staging -> grid within the same transaction.
        for (uint256 i = 0; i < SIZE; ++i) {
            uint8 staged = staging[i];
            if (grid[i] != staged) {
                grid[i] = staged;
            }
        }

        emit StepComputed();
    }

    // View API for on-chain inspection.
    function countNeighbors(uint256 cellId) external view returns (uint8) {
        if (cellId >= SIZE) revert CellOutOfBounds();
        uint256[16] memory currentWords = _snapshotGrid();
        return _countNeighborsPacked(cellId, currentWords);
    }

    // Pure helper that counts neighbors against an in-memory packed state snapshot.
    function _countNeighborsPacked(uint256 cellId, uint256[16] memory words) internal pure returns (uint8 neighbors) {
        uint256 x = cellId >> 5; // divide by 32
        uint256 y = cellId & 31; // modulo 32

        uint256 xStart = x == 0 ? 0 : x - 1;
        uint256 xEnd = x == (WIDTH - 1) ? (WIDTH - 1) : x + 1;
        uint256 yStart = y == 0 ? 0 : y - 1;
        uint256 yEnd = y == (HEIGHT - 1) ? (HEIGHT - 1) : y + 1;

        for (uint256 nx = xStart; nx <= xEnd; ++nx) {
            for (uint256 ny = yStart; ny <= yEnd; ++ny) {
                if (nx == x && ny == y) continue;

                uint256 nId = (nx << 5) | ny;
                neighbors += uint8((words[nId >> 6] >> (nId & 63)) & 1);
            }
        }
    }

    function _snapshotGrid() internal view returns (uint256[16] memory words) {
        for (uint256 i = 0; i < SIZE; ++i) {
            if (grid[i] == 1) {
                words[i >> 6] |= (uint256(1) << (i & 63));
            }
        }
    }
}
