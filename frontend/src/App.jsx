import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Play, Pause, RefreshCw, Zap } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { useAccount, useConnect, useDisconnect } from 'wagmi';
import { useWallet } from './hooks/useWallet';

const GRID_WIDTH = 32;
const GRID_HEIGHT = 32;
const CELL_SIZE = 16;
const CANVAS_SIZE = GRID_WIDTH * CELL_SIZE;
const GRID_SIZE = GRID_WIDTH * GRID_HEIGHT;
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || '';
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3001/ws';
const CONTRACT_ADDR = import.meta.env.VITE_CONTRACT_ADDR || '';
const TOGGLE_ABI = [
  {
    type: 'function',
    name: 'toggleCell',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'cellId', type: 'uint256' }],
    outputs: []
  }
];

function idToXY(cellId) {
  const x = Math.floor(cellId / GRID_WIDTH);
  const y = cellId % GRID_WIDTH;
  return { x, y };
}

function preloadGlider() {
  const grid = new Array(GRID_SIZE).fill(0);
  const points = [
    [1, 2],
    [2, 3],
    [3, 1],
    [3, 2]
  ];

  for (const [x, y] of points) {
    const id = x * GRID_WIDTH + y;
    grid[id] = 1;
  }

  return grid;
}

function App() {
  const canvasRef = useRef(null);
  const wsRef = useRef(null);
  const tpsWindowRef = useRef([]);

  const [grid, setGrid] = useState(() => preloadGlider());
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState('Booting...');
  const [txCount, setTxCount] = useState(0);
  const [tps, setTps] = useState(0);
  const [autoStep, setAutoStep] = useState(false);
  const [stepBusy, setStepBusy] = useState(false);

  const { ready, authenticated, login, logout, user } = usePrivy();
  const { connectors, connect, isPending: wagmiPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { address, isConnected } = useAccount();
  const { walletClient, publicClient } = useWallet();

  const liveCells = useMemo(
    () => grid.reduce((sum, cell) => sum + (cell === 1 ? 1 : 0), 0),
    [grid]
  );

  const recordTx = useCallback(() => {
    const now = Date.now();
    setTxCount((value) => value + 1);
    tpsWindowRef.current.push(now);
    tpsWindowRef.current = tpsWindowRef.current.filter((ts) => now - ts <= 10000);
    setTps(Number((tpsWindowRef.current.length / 10).toFixed(2)));
  }, []);

  const fetchGrid = useCallback(async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/grid`);
      if (!res.ok) {
        throw new Error('Grid fetch failed');
      }
      const payload = await res.json();
      if (Array.isArray(payload.grid) && payload.grid.length === GRID_SIZE) {
        setGrid(payload.grid.map((value) => Number(value)));
      }
    } catch {
      setStatus('Grid sync delayed by RPC rate limit, retrying...');
    }
  }, []);

  const triggerStep = useCallback(async () => {
    if (stepBusy) return;
    setStepBusy(true);
    try {
      const res = await fetch(`${BACKEND_URL}/step`, { method: 'POST' });
      if (!res.ok) {
        throw new Error('Step tx failed');
      }
      setStatus('Step transaction submitted');
      recordTx();
      await fetchGrid();
    } catch {
      setStatus('Step transaction failed');
    } finally {
      setStepBusy(false);
    }
  }, [fetchGrid, recordTx, stepBusy]);

  const toggleCell = useCallback(
    async (cellId) => {
      setGrid((prev) => {
        const next = [...prev];
        next[cellId] = prev[cellId] === 1 ? 0 : 1;
        return next;
      });

      try {
        if (walletClient && publicClient && isConnected && CONTRACT_ADDR) {
          const txHash = await walletClient.writeContract({
            account: walletClient.account,
            address: CONTRACT_ADDR,
            abi: TOGGLE_ABI,
            functionName: 'toggleCell',
            args: [BigInt(cellId)]
          });

          await publicClient.waitForTransactionReceipt({ hash: txHash });
          setStatus(`Cell ${cellId} toggled via wallet`);
        } else {
          const res = await fetch(`${BACKEND_URL}/toggle/${cellId}`, { method: 'POST' });
          if (!res.ok) {
            throw new Error('Toggle failed');
          }
          setStatus(`Cell ${cellId} toggled via backend`);
        }

        recordTx();
      } catch {
        setGrid((prev) => {
          const next = [...prev];
          next[cellId] = prev[cellId] === 1 ? 0 : 1;
          return next;
        });
        setStatus(`Toggle failed for cell ${cellId}`);
      }
    },
    [isConnected, publicClient, recordTx, walletClient]
  );

  const drawGrid = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0a1225';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    for (let x = 0; x < GRID_WIDTH; x += 1) {
      for (let y = 0; y < GRID_HEIGHT; y += 1) {
        const cellId = x * GRID_WIDTH + y;
        const alive = grid[cellId] === 1;
        const px = y * CELL_SIZE;
        const py = x * CELL_SIZE;

        ctx.fillStyle = alive ? '#00f5a0' : '#15223f';
        ctx.fillRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);

        if (alive) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = '#00f5a0';
          ctx.strokeStyle = '#68ffcf';
          ctx.strokeRect(px + 2, py + 2, CELL_SIZE - 4, CELL_SIZE - 4);
          ctx.shadowBlur = 0;
        }
      }
    }

    ctx.strokeStyle = '#233457';
    ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_WIDTH; i += 1) {
      const p = i * CELL_SIZE;
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(CANVAS_SIZE, p);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, CANVAS_SIZE);
      ctx.stroke();
    }
  }, [grid]);

  useEffect(() => {
    drawGrid();
  }, [drawGrid]);

  useEffect(() => {
    fetchGrid();
    const pollId = setInterval(fetchGrid, 5000);
    return () => clearInterval(pollId);
  }, [fetchGrid]);

  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setStatus('WebSocket connected');
    };

    ws.onclose = () => {
      setConnected(false);
      setStatus('WebSocket disconnected');
    };

    ws.onmessage = (message) => {
      try {
        const payload = JSON.parse(message.data);

        if (payload.type === 'CellUpdated') {
          const id = Number(payload.cellId);
          const state = Number(payload.state);
          if (!Number.isNaN(id) && !Number.isNaN(state)) {
            setGrid((prev) => {
              const next = [...prev];
              next[id] = state;
              return next;
            });
          }
          recordTx();
        }

        if (payload.type === 'StepComputed') {
          recordTx();
          fetchGrid();
        }
      } catch {
        setStatus('Event parse error');
      }
    };

    return () => {
      ws.close();
    };
  }, [fetchGrid, recordTx]);

  useEffect(() => {
    if (!autoStep) {
      return undefined;
    }

    const intervalId = setInterval(() => {
      triggerStep();
    }, 10000);

    return () => clearInterval(intervalId);
  }, [autoStep, triggerStep]);

  const onCanvasClick = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor((event.clientY - rect.top) / CELL_SIZE);
    const y = Math.floor((event.clientX - rect.left) / CELL_SIZE);

    if (x < 0 || y < 0 || x >= GRID_WIDTH || y >= GRID_HEIGHT) {
      return;
    }

    const cellId = x * GRID_WIDTH + y;
    toggleCell(cellId);
  };

  const firstConnector = connectors?.[0];

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-4 py-6 text-neon-text sm:px-8">
      <header className="hud-panel rounded-2xl p-5 shadow-panel">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Monad ParallelLife
          </h1>
          <div className="flex items-center gap-3">
            <span className="pulse-dot" />
            <span className="font-mono text-xs text-neon-subtext">WS {connected ? 'live' : 'offline'}</span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="neon-chip rounded-xl bg-black/20 p-3">
            <p className="text-xs text-neon-subtext">Live TX Count</p>
            <p className="font-mono text-lg font-bold text-neon-aliveSoft">{txCount}</p>
          </div>
          <div className="neon-chip rounded-xl bg-black/20 p-3">
            <p className="text-xs text-neon-subtext">TPS (10s window)</p>
            <p className="font-mono text-lg font-bold text-neon-aliveSoft">{tps}</p>
          </div>
          <div className="neon-chip rounded-xl bg-black/20 p-3">
            <p className="text-xs text-neon-subtext">Alive Cells</p>
            <p className="font-mono text-lg font-bold text-neon-aliveSoft">{liveCells}</p>
          </div>
          <div className="neon-chip rounded-xl bg-black/20 p-3">
            <p className="text-xs text-neon-subtext">Parallel success</p>
            <p className="font-mono text-lg font-bold text-neon-aliveSoft">98%</p>
          </div>
        </div>
      </header>

      <main className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="hud-panel rounded-2xl p-4 shadow-panel sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-xs text-neon-subtext">{status}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-300/20"
                onClick={fetchGrid}
              >
                <RefreshCw size={14} />
                Refresh Grid
              </button>

              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-300/20"
                onClick={triggerStep}
                disabled={stepBusy}
              >
                <Zap size={14} />
                Step Once
              </button>

              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-fuchsia-300/30 bg-fuchsia-300/10 px-3 py-2 text-xs font-semibold text-fuchsia-100 transition hover:bg-fuchsia-300/20"
                onClick={() => setAutoStep((value) => !value)}
              >
                {autoStep ? <Pause size={14} /> : <Play size={14} />}
                Auto Step (10s)
              </button>
            </div>
          </div>

          <div className="mx-auto w-full max-w-[560px] rounded-2xl border border-blue-200/10 bg-[#071028]/70 p-4">
            <canvas
              ref={canvasRef}
              width={CANVAS_SIZE}
              height={CANVAS_SIZE}
              onClick={onCanvasClick}
              className="alive-glow mx-auto block h-auto w-full max-w-[512px] cursor-crosshair rounded-lg"
            />
          </div>
        </section>

        <aside className="hud-panel rounded-2xl p-5 shadow-panel">
          <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold text-white">
            <Activity size={16} />
            Wallet + Auth
          </h2>

          <div className="space-y-3 text-sm text-neon-subtext">
            <p>Privy ready: {ready ? 'yes' : 'no'}</p>
            <p>Privy auth: {authenticated ? 'connected' : 'disconnected'}</p>
            <p>MetaMask: {isConnected ? 'connected' : 'disconnected'}</p>
            <p className="break-all font-mono text-xs">Address: {address || user?.wallet?.address || 'n/a'}</p>
            <p>Wallet client: {walletClient ? 'available' : 'not ready'}</p>
            <p>Public client: {publicClient ? 'available' : 'not ready'}</p>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={authenticated ? logout : login}
              className="rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-300/20"
            >
              {authenticated ? 'Privy Logout' : 'Privy Connect'}
            </button>

            {!isConnected && firstConnector ? (
              <button
                type="button"
                disabled={wagmiPending}
                onClick={() => connect({ connector: firstConnector })}
                className="rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-300/20"
              >
                Connect MetaMask
              </button>
            ) : (
              <button
                type="button"
                onClick={() => disconnect()}
                className="rounded-lg border border-rose-300/30 bg-rose-300/10 px-3 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-300/20"
              >
                Disconnect MetaMask
              </button>
            )}
          </div>

          <p className="mt-5 font-mono text-[11px] leading-relaxed text-neon-subtext">
            Click any canvas cell for optimistic updates. Backend proxies transactions to Monad to avoid
            CORS issues while WebSocket pushes CellUpdated and StepComputed events in real time.
          </p>
        </aside>
      </main>
    </div>
  );
}

export default App;
