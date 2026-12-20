import { Chess } from "chess.js";
import type {
  BlunderSeverity,
  ChessColor,
  ChessPhase,
} from "@/types/chess";

export const STOCKFISH_WORKER_PATH = "/stockfish/stockfish-19-lite-single.js";

export interface StockfishEvaluation {
  bestMoveUci: string;
  /** Centipawns normalized to White's perspective (+ = White, - = Black). */
  scoreCp: number;
  /** Forced mate in N moves normalized to White's perspective, if any. */
  mate: number | null;
}

export interface DetectedClientBlunder {
  move_number: number;
  fen_before: string;
  played_move_san: string;
  best_move_uci: string;
  best_move_san: string | null;
  eval_before_cp: number;
  eval_after_cp: number;
  eval_swing_cp: number;
  severity: BlunderSeverity;
  phase: ChessPhase;
}

export interface LiveAnalysisProgress {
  completedSteps: number;
  totalSteps: number;
  evalHistoryCp: number[];
  blunders: DetectedClientBlunder[];
}

export interface FullGameAnalysisResult {
  evalHistoryCp: number[];
  blunders: DetectedClientBlunder[];
  accuracyEstimate: number;
}

function getSideToMoveFromFen(fen: string): "w" | "b" {
  const parts = fen.split(" ");
  return parts[1] === "b" ? "b" : "w";
}

function mateToCp(mateInWhitePerspective: number): number {
  if (mateInWhitePerspective > 0) {
    return Math.max(1000, 10000 - mateInWhitePerspective * 100);
  }
  if (mateInWhitePerspective < 0) {
    return Math.min(-1000, -10000 + Math.abs(mateInWhitePerspective) * 100);
  }
  return 0;
}

/**
 * Browser Web Worker wrapper for Stockfish WASM (`lite-single`) over UCI.
 * Always normalizes centipawns and mate scores to White's perspective.
 */
export class StockfishWorkerClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private listeners: ((line: string) => void)[] = [];
  private terminated = false;

  private ensureWorker(): Worker {
    if (this.terminated) {
      throw new Error("Stockfish-workern har redan avslutats.");
    }
    if (!this.worker) {
      const worker = new Worker(STOCKFISH_WORKER_PATH);
      worker.onmessage = (event: MessageEvent<string>) => {
        const payload =
          typeof event.data === "string" ? event.data : String(event.data ?? "");
        const lines = payload.split(/\r?\n/);
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          for (const listener of [...this.listeners]) {
            listener(line);
          }
        }
      };
      this.worker = worker;
    }
    return this.worker;
  }

  private post(command: string) {
    if (this.terminated) return;
    this.ensureWorker().postMessage(command);
  }

  private waitFor(
    predicate: (line: string) => boolean,
    signal?: AbortSignal,
    timeoutMs = 45000,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      if (this.terminated || signal?.aborted) {
        reject(new DOMException("Analysen avbröts.", "AbortError"));
        return;
      }

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout från Stockfish WASM (${timeoutMs}ms)`));
      }, timeoutMs);

      const onAbort = () => {
        cleanup();
        this.post("stop");
        reject(new DOMException("Analysen avbröts.", "AbortError"));
      };

      const onLine = (line: string) => {
        if (predicate(line)) {
          cleanup();
          resolve(line);
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.listeners = this.listeners.filter((l) => l !== onLine);
      };

      signal?.addEventListener("abort", onAbort, { once: true });
      this.listeners.push(onLine);
    });
  }

  async init(signal?: AbortSignal): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = (async () => {
      this.ensureWorker();

      const uciOk = this.waitFor((line) => line === "uciok", signal);
      this.post("uci");
      await uciOk;

      const readyOk = this.waitFor((line) => line === "readyok", signal);
      this.post("isready");
      await readyOk;
    })();

    return this.readyPromise;
  }

  /**
   * Evaluates a FEN position via UCI.
   * Always sends `stop` before starting a new search and normalizes score/mate to White's perspective.
   */
  async evaluatePosition(
    fen: string,
    depth = 14,
    signal?: AbortSignal,
  ): Promise<StockfishEvaluation> {
    await this.init(signal);

    if (this.terminated || signal?.aborted) {
      throw new DOMException("Analysen avbröts.", "AbortError");
    }

    const sideToMove = getSideToMoveFromFen(fen);
    const whiteSign = sideToMove === "b" ? -1 : 1;

    // Ensure any previous search is stopped cleanly before evaluating the new position
    this.post("stop");
    const readyPromise = this.waitFor((line) => line === "readyok", signal);
    this.post("isready");
    await readyPromise;

    let latestScoreCp = 0;
    let latestMate: number | null = null;

    const onInfo = (line: string) => {
      if (!line.startsWith("info ")) return;

      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      if (mateMatch) {
        const rawMate = parseInt(mateMatch[1], 10);
        const normalizedMate = rawMate * whiteSign;
        latestMate = normalizedMate;
        latestScoreCp =
          rawMate === 0
            ? -10000 * whiteSign
            : mateToCp(normalizedMate);
        return;
      }

      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      if (cpMatch) {
        latestMate = null;
        latestScoreCp = parseInt(cpMatch[1], 10) * whiteSign;
      }
    };

    this.listeners.push(onInfo);

    try {
      const bestMovePromise = this.waitFor(
        (line) => line.startsWith("bestmove "),
        signal,
        60000,
      );
      this.post(`position fen ${fen}`);
      this.post(`go depth ${depth}`);
      const bestMoveLine = await bestMovePromise;
      const bestMoveUci = bestMoveLine.split(/\s+/)[1] || "(none)";

      return {
        bestMoveUci,
        scoreCp: Math.max(-10000, Math.min(10000, Math.round(latestScoreCp))),
        mate: latestMate,
      };
    } finally {
      this.listeners = this.listeners.filter((l) => l !== onInfo);
    }
  }

  stop() {
    this.post("stop");
  }

  terminate() {
    this.terminated = true;
    this.listeners = [];
    if (this.worker) {
      try {
        this.worker.postMessage("quit");
      } catch {
        // ignore
      }
      this.worker.terminate();
      this.worker = null;
    }
  }
}

function detectPhase(chess: Chess, moveNumber: number): ChessPhase {
  if (moveNumber <= 10) return "opening";

  const board = chess.board();
  let minorAndMajorCount = 0;
  let queensCount = 0;

  for (const row of board) {
    for (const piece of row) {
      if (!piece) continue;
      if (piece.type === "q") {
        queensCount += 1;
        minorAndMajorCount += 1;
      } else if (
        piece.type === "r" ||
        piece.type === "b" ||
        piece.type === "n"
      ) {
        minorAndMajorCount += 1;
      }
    }
  }

  if (queensCount === 0 || minorAndMajorCount <= 6) {
    return "endgame";
  }

  return "middlegame";
}

function classifySwing(swingCp: number): BlunderSeverity | null {
  if (swingCp >= 250) return "blunder";
  if (swingCp >= 100) return "mistake";
  if (swingCp >= 50) return "inaccuracy";
  return null;
}

function uciToSan(fen: string, uci: string): string | null {
  if (!uci || uci === "(none)" || uci.length < 4) return null;
  try {
    const temp = new Chess(fen);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    const move = temp.move({ from, to, promotion });
    return move?.san ?? null;
  } catch {
    return null;
  }
}

/**
 * Analyzes an entire PGN game in the browser using Stockfish WASM.
 * Evaluates every position, emits live progress updates, and returns ALL detected mistakes (no cap).
 */
export async function analyzeGameInBrowser(
  engine: StockfishWorkerClient,
  pgn: string,
  playerColor: ChessColor,
  options: {
    depth?: number;
    signal?: AbortSignal;
    onProgress?: (progress: LiveAnalysisProgress) => void;
  } = {},
): Promise<FullGameAnalysisResult> {
  const depth = options.depth ?? 14;
  const { signal, onProgress } = options;

  const fullGame = new Chess();
  fullGame.loadPgn(pgn);
  const history = fullGame.history({ verbose: true });

  const replay = new Chess();
  const evalHistoryCp: number[] = [20];
  const blunders: DetectedClientBlunder[] = [];
  const cpLosses: number[] = [];

  const totalSteps = history.length;
  const playerSign = playerColor === "white" ? 1 : -1;

  // Evaluate initial position or move-by-move
  let previousBestMoveUci = "(none)";

  for (let i = 0; i < history.length; i++) {
    if (signal?.aborted) {
      throw new DOMException("Analysen avbröts.", "AbortError");
    }

    const move = history[i];
    const moveNumber = Math.floor(i / 2) + 1;
    const fenBefore = replay.fen();
    const isPlayerTurn =
      (playerColor === "white" && move.color === "w") ||
      (playerColor === "black" && move.color === "b");

    // Ensure we have an exact evaluation & best move for fenBefore
    let evalBeforeWhiteCp = evalHistoryCp[i];
    if (isPlayerTurn) {
      if (i === 0 || previousBestMoveUci === "(none)") {
        const evalBefore = await engine.evaluatePosition(
          fenBefore,
          depth,
          signal,
        );
        evalBeforeWhiteCp = evalBefore.scoreCp;
        evalHistoryCp[i] = evalBeforeWhiteCp;
        previousBestMoveUci = evalBefore.bestMoveUci;
      }
    }

    const phase = detectPhase(replay, moveNumber);
    replay.move(move);

    // Evaluate position AFTER the move (also serves as `before` for the next move!)
    let evalAfterWhiteCp: number;
    let nextBestMoveUci = "(none)";

    if (replay.isCheckmate()) {
      // Side to move is checkmated: if White to move -> Black won (-10000)
      evalAfterWhiteCp = replay.turn() === "w" ? -10000 : 10000;
    } else if (replay.isDraw() || replay.isStalemate()) {
      evalAfterWhiteCp = 0;
    } else {
      const evalAfter = await engine.evaluatePosition(
        replay.fen(),
        depth,
        signal,
      );
      evalAfterWhiteCp = evalAfter.scoreCp;
      nextBestMoveUci = evalAfter.bestMoveUci;
    }

    evalHistoryCp[i + 1] = evalAfterWhiteCp;

    if (isPlayerTurn) {
      const evalBeforePlayerCp = evalBeforeWhiteCp * playerSign;
      const evalAfterPlayerCp = evalAfterWhiteCp * playerSign;
      const swingCp = evalBeforePlayerCp - evalAfterPlayerCp;

      cpLosses.push(Math.max(0, Math.min(swingCp, 1000)));

      const severity = classifySwing(swingCp);
      if (severity) {
        blunders.push({
          move_number: moveNumber,
          fen_before: fenBefore,
          played_move_san: move.san,
          best_move_uci: previousBestMoveUci,
          best_move_san: uciToSan(fenBefore, previousBestMoveUci),
          eval_before_cp: evalBeforePlayerCp,
          eval_after_cp: evalAfterPlayerCp,
          eval_swing_cp: swingCp,
          severity,
          phase,
        });
      }
    }

    previousBestMoveUci = nextBestMoveUci;

    onProgress?.({
      completedSteps: i + 1,
      totalSteps,
      evalHistoryCp: [...evalHistoryCp],
      blunders: [...blunders],
    });
  }

  const avgLoss =
    cpLosses.length > 0
      ? cpLosses.reduce((sum, val) => sum + val, 0) / cpLosses.length
      : 0;
  const accuracyEstimate = Number(
    Math.max(0, Math.min(100, 100 * Math.exp(-0.004 * avgLoss))).toFixed(2),
  );

  // Return ALL detected mistakes sorted by move number (no 5-mistake cap)
  blunders.sort((a, b) => a.move_number - b.move_number);

  return {
    evalHistoryCp,
    blunders,
    accuracyEstimate,
  };
}
