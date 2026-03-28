require("dotenv").config();

const express = require("express");
const cors = require("cors");
const http = require("http");
const WebSocket = require("ws");
const { ethers } = require("ethers");

const PORT = Number(process.env.PORT || 3001);
const MONAD_RPC = process.env.MONAD_RPC || "https://testnet-rpc.monad.xyz";
const CONTRACT_ADDR = process.env.CONTRACT_ADDR;
const DEFAULT_PRIVATE_KEY = process.env.PRIVATE_KEY;
const EVENT_BACKFILL_BLOCKS = Number(process.env.EVENT_BACKFILL_BLOCKS || 40);

if (!CONTRACT_ADDR) {
  throw new Error("Missing CONTRACT_ADDR in environment");
}

const ABI = [
  "event CellUpdated(uint256 indexed cellId, uint8 state)",
  "event StepComputed()",
  "function grid(uint256) view returns (uint8)",
  "function toggleCell(uint256 cellId)",
  "function computeStep()"
];

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

const provider = new ethers.JsonRpcProvider(MONAD_RPC);
const readContract = new ethers.Contract(CONTRACT_ADDR, ABI, provider);
const iface = new ethers.Interface(ABI);

const eventBuffer = [];
const MAX_EVENTS = 100;
const sseClients = new Set();
const GRID_SIZE = 1024;

let gridCache = new Array(GRID_SIZE).fill(0);
let hasGridCache = false;
let isSyncingGrid = false;
let gridSyncedAt = null;

let lastScannedBlock = null;
const POLL_INTERVAL_MS = 10000;

async function handleToggle(req, res) {
  try {
    const cellId = Number(req.params.cellId);
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= 1024) {
      return res.status(400).json({ error: "cellId must be an integer in [0, 1023]" });
    }

    const privateKey = parseSignerKey(req);
    const wallet = new ethers.Wallet(privateKey, provider);
    const writeContract = new ethers.Contract(CONTRACT_ADDR, ABI, wallet);

    const tx = await writeContract.toggleCell(cellId);
    const receipt = await tx.wait();

    if (hasGridCache) {
      gridCache[cellId] = gridCache[cellId] === 1 ? 0 : 1;
      gridSyncedAt = new Date().toISOString();
    }

    return res.json({
      txHash: tx.hash,
      blockNumber: receipt ? receipt.blockNumber : null,
      status: receipt ? receipt.status : null,
      cellId
    });
  } catch (error) {
    return res.status(500).json({ error: "Failed to submit toggle transaction", details: String(error.message || error) });
  }
}

async function handleStep(req, res) {
  try {
    const privateKey = parseSignerKey(req);
    const wallet = new ethers.Wallet(privateKey, provider);
    const writeContract = new ethers.Contract(CONTRACT_ADDR, ABI, wallet);

    const tx = await writeContract.computeStep();
    const receipt = await tx.wait();

    // Step mutates many cells; refresh cache asynchronously.
    syncGridFromContract().catch((error) => {
      // eslint-disable-next-line no-console
      console.error("Grid resync error:", error.message || error);
    });

    return res.json({
      txHash: tx.hash,
      blockNumber: receipt ? receipt.blockNumber : null,
      status: receipt ? receipt.status : null
    });
  } catch (error) {
    return res.status(500).json({ error: "Failed to submit step transaction", details: String(error.message || error) });
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readGridCellRateLimited(cellId, maxAttempts = 6) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const value = await readContract.grid(cellId);
      return Number(value);
    } catch (error) {
      const message = String(error.message || error);
      const isRateLimit =
        message.includes("request limit") ||
        message.includes("requests limited") ||
        message.includes("429");

      if (attempt === maxAttempts) {
        throw error;
      }

      await sleep(isRateLimit ? 350 : 150);
    }
  }

  throw new Error(`Failed to read grid cell ${cellId}`);
}

async function syncGridFromContract() {
  if (isSyncingGrid) {
    return;
  }

  isSyncingGrid = true;
  try {
    const next = new Array(GRID_SIZE);
    for (let i = 0; i < GRID_SIZE; i += 1) {
      next[i] = await readGridCellRateLimited(i);
      // Keep below strict RPC request-per-second limits.
      await sleep(85);
    }
    gridCache = next;
    hasGridCache = true;
    gridSyncedAt = new Date().toISOString();
  } finally {
    isSyncingGrid = false;
  }
}

function pushEvent(evt) {
  eventBuffer.push(evt);
  if (eventBuffer.length > MAX_EVENTS) {
    eventBuffer.shift();
  }
}

function wsBroadcast(payload) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

function sseBroadcast(payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    res.write(data);
  }
}

function publishEvent(payload) {
  pushEvent(payload);
  wsBroadcast(payload);
  sseBroadcast(payload);
}

function parseSignerKey(req) {
  const headerKey = req.header("x-signer-private-key") || req.header("x-private-key");
  const key = headerKey || DEFAULT_PRIVATE_KEY;
  if (!key) {
    throw new Error("Missing signer private key. Set x-signer-private-key header or PRIVATE_KEY env");
  }
  return key;
}

function normalizeBigInts(obj) {
  return JSON.parse(
    JSON.stringify(obj, (_, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

app.get("/health", (_req, res) => {
  res.status(200).send("OK");
});

app.get("/grid", async (_req, res) => {
  try {
    if (!hasGridCache && !isSyncingGrid) {
      await syncGridFromContract();
    }

    res.json({
      size: GRID_SIZE,
      grid: gridCache,
      syncing: isSyncingGrid,
      syncedAt: gridSyncedAt
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch grid", details: String(error.message || error) });
  }
});

app.post("/toggle/:cellId", handleToggle);
app.get("/toggle/:cellId", handleToggle);
app.post("/step", handleStep);
app.get("/step", handleStep);

app.get("/events", (_req, res) => {
  if (_req.query.stream === "true") {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    sseClients.add(res);

    res.write(`data: ${JSON.stringify({ type: "snapshot", events: eventBuffer })}\n\n`);

    _req.on("close", () => {
      sseClients.delete(res);
    });
    return;
  }

  res.json({ count: eventBuffer.length, events: eventBuffer });
});

server.on("upgrade", (request, socket, head) => {
  if (request.url !== "/ws") {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit("connection", ws, request);
  });
});

wss.on("connection", (ws) => {
  ws.send(
    JSON.stringify({
      type: "connected",
      message: "Subscribed to ParallelLife events",
      recentEvents: eventBuffer
    })
  );
});

async function pollContractEvents() {
  try {
    const currentBlock = await provider.getBlockNumber();

    if (lastScannedBlock === null) {
      // Backfill a small recent window so /events is populated after restart.
      lastScannedBlock = Math.max(0, currentBlock - EVENT_BACKFILL_BLOCKS - 1);
    }

    if (currentBlock <= lastScannedBlock) {
      return;
    }

    const fromBlock = lastScannedBlock + 1;
    const toBlock = currentBlock;

    const logs = await provider.getLogs({
      address: CONTRACT_ADDR,
      fromBlock,
      toBlock
    });

    for (const log of logs) {
      let parsed;
      try {
        parsed = iface.parseLog(log);
      } catch {
        continue;
      }

      if (!parsed) {
        continue;
      }

      if (parsed.name === "CellUpdated") {
        const payload = normalizeBigInts({
          type: "CellUpdated",
          cellId: parsed.args.cellId,
          state: parsed.args.state,
          txHash: log.transactionHash,
          blockNumber: log.blockNumber,
          timestamp: new Date().toISOString()
        });
        publishEvent(payload);
      }

      if (parsed.name === "StepComputed") {
        const payload = normalizeBigInts({
          type: "StepComputed",
          txHash: log.transactionHash,
          blockNumber: log.blockNumber,
          timestamp: new Date().toISOString()
        });
        publishEvent(payload);

        // Step updates many cells; refresh cache asynchronously.
        syncGridFromContract().catch((error) => {
          // eslint-disable-next-line no-console
          console.error("Grid resync error:", error.message || error);
        });
      }
    }

    lastScannedBlock = toBlock;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("Event polling error:", error.message || error);
  }
}

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`ParallelLife backend running on port ${PORT}`);
  // eslint-disable-next-line no-console
  console.log(`RPC: ${MONAD_RPC}`);
  // eslint-disable-next-line no-console
  console.log(`Contract: ${CONTRACT_ADDR}`);

  syncGridFromContract().catch((error) => {
    // eslint-disable-next-line no-console
    console.error("Initial grid sync error:", error.message || error);
  });

  setInterval(() => {
    pollContractEvents();
  }, POLL_INTERVAL_MS);

  pollContractEvents();
});

process.on("SIGINT", async () => {
  process.exit(0);
});
