"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Arrow } from "react-chessboard";
import {
  StockfishWorkerClient,
  analyzeGameInBrowser,
  type DetectedClientBlunder,
} from "@/lib/stockfish";
import { getSoundForMove, playChessSound } from "@/lib/chessSounds";
import type { ChessBlunder, ChessGameWithBlunders } from "@/types/chess";
import MemoizedChessboard from "./MemoizedChessboard";

interface GameReplayModalProps {
  game: ChessGameWithBlunders;
  initialMoveIndex?: number;
  onClose: () => void;
  onAnalysisComplete?: (updatedGame: ChessGameWithBlunders) => void;
}

interface ParsedMove {
  san: string;
  from: string;
  to: string;
  color: "w" | "b";
  moveNumber: number;
  flags: string;
  isCheck: boolean;
  isGameEnd: boolean;
}

interface IndexedBlunder extends ChessBlunder {
  halfMoveIndex: number;
  playedFrom: string | null;
  playedTo: string | null;
}

const EMPTY_ARROWS: Arrow[] = [];
const SOUND_MUTED_STORAGE_KEY = "chess_sound_muted";
const ANIMATIONS_STORAGE_KEY = "chess_animations_enabled";

function readInitialMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SOUND_MUTED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readInitialAnimationsEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(ANIMATIONS_STORAGE_KEY);
    if (stored === "true") return true;
    if (stored === "false") return false;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return true;
  }
}

function fenCore(fen: string): string {
  return fen.split(" ").slice(0, 4).join(" ");
}

function formatEvalCp(cp: number): string {
  if (Math.abs(cp) >= 9000) {
    return cp > 0 ? "+M" : "-M";
  }
  const pawns = (cp / 100).toFixed(1);
  return cp > 0 ? `+${pawns}` : pawns;
}

function cpToWhitePercent(cp: number): number {
  if (cp >= 9000) return 100;
  if (cp <= -9000) return 0;
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + (clamped / 1000) * 45;
}

function severityMeta(severity: ChessBlunder["severity"]) {
  switch (severity) {
    case "blunder":
      return {
        label: "Blunder",
        badge: "bg-red-100 text-red-700 border-red-200",
        row: "border-red-200 bg-red-50/70",
      };
    case "mistake":
      return {
        label: "Misstag",
        badge: "bg-amber-100 text-amber-800 border-amber-200",
        row: "border-amber-200 bg-amber-50/70",
      };
    default:
      return {
        label: "Oexakt",
        badge: "bg-sky-100 text-sky-700 border-sky-200",
        row: "border-sky-200 bg-sky-50/70",
      };
  }
}

function buildFallbackEvalSeries(
  game: ChessGameWithBlunders,
  totalPositions: number,
  indexedBlunders: IndexedBlunder[],
): number[] {
  const safeLength = Math.max(totalPositions, 1);
  const anchors = new Map<number, number>();
  anchors.set(0, 20);

  const playerToWhiteSign = game.player_color === "white" ? 1 : -1;

  for (const b of indexedBlunders) {
    const idx = Math.max(0, Math.min(b.halfMoveIndex, safeLength - 1));
    anchors.set(idx, b.eval_before_cp * playerToWhiteSign);
    if (idx + 1 < safeLength) {
      anchors.set(idx + 1, b.eval_after_cp * playerToWhiteSign);
    }
  }

  const lastIdx = safeLength - 1;
  if (!anchors.has(lastIdx)) {
    const whiteWon =
      (game.player_color === "white" && game.result === "win") ||
      (game.player_color === "black" && game.result === "loss");
    const blackWon =
      (game.player_color === "black" && game.result === "win") ||
      (game.player_color === "white" && game.result === "loss");
    anchors.set(lastIdx, whiteWon ? 800 : blackWon ? -800 : 0);
  }

  const sortedAnchorKeys = Array.from(anchors.keys()).sort((a, b) => a - b);
  const evals: number[] = new Array(safeLength).fill(0);

  for (let a = 0; a < sortedAnchorKeys.length; a++) {
    const startKey = sortedAnchorKeys[a];
    const startVal = anchors.get(startKey)!;
    evals[startKey] = startVal;

    if (a + 1 < sortedAnchorKeys.length) {
      const endKey = sortedAnchorKeys[a + 1];
      const endVal = anchors.get(endKey)!;
      const span = endKey - startKey;
      for (let k = startKey + 1; k < endKey; k++) {
        const t = (k - startKey) / span;
        evals[k] = Math.round(startVal + (endVal - startVal) * t);
      }
    }
  }

  return evals;
}

function toDisplayBlunders(
  gameId: string,
  blunders: DetectedClientBlunder[],
): ChessBlunder[] {
  return blunders.map((b, idx) => ({
    id: `live-${gameId}-${b.move_number}-${idx}`,
    game_id: gameId,
    move_number: b.move_number,
    fen_before: b.fen_before,
    played_move_san: b.played_move_san,
    best_move_uci: b.best_move_uci,
    best_move_san: b.best_move_san,
    eval_before_cp: b.eval_before_cp,
    eval_after_cp: b.eval_after_cp,
    eval_swing_cp: b.eval_swing_cp,
    severity: b.severity,
    phase: b.phase,
    created_at: "",
  }));
}

export default function GameReplayModal({
  game,
  initialMoveIndex = 0,
  onClose,
  onAnalysisComplete,
}: GameReplayModalProps) {
  const { positions, moves } = useMemo(() => {
    const startFen = new Chess().fen();
    const posList: string[] = [startFen];
    const moveList: ParsedMove[] = [];

    try {
      const parser = new Chess();
      parser.loadPgn(game.pgn);
      const history = parser.history({ verbose: true });

      const replay = new Chess();
      for (let i = 0; i < history.length; i++) {
        const mv = history[i];
        replay.move(mv);
        posList.push(replay.fen());
        moveList.push({
          san: mv.san,
          from: mv.from,
          to: mv.to,
          color: mv.color,
          moveNumber: Math.floor(i / 2) + 1,
          flags: mv.flags,
          isCheck: replay.inCheck(),
          isGameEnd:
            replay.isCheckmate() ||
            replay.isDraw() ||
            replay.isStalemate() ||
            i === history.length - 1,
        });
      }
    } catch (err) {
      console.error("Kunde inte parsa PGN för uppspelning:", err);
    }

    return { positions: posList, moves: moveList };
  }, [game.pgn]);

  const [isMuted, setIsMuted] = useState<boolean>(readInitialMuted);
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(
    readInitialAnimationsEnabled,
  );

  const toggleMuted = () => {
    setIsMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_MUTED_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleAnimations = () => {
    setAnimationsEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ANIMATIONS_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const hasCachedAnalysis =
    game.stockfish_analyzed &&
    Array.isArray(game.eval_history_cp) &&
    game.eval_history_cp.length >= 2;

  const [analysisRunKey, setAnalysisRunKey] = useState<number>(() =>
    hasCachedAnalysis ? 0 : 1,
  );
  const [liveEvals, setLiveEvals] = useState<number[] | null>(() =>
    hasCachedAnalysis ? (game.eval_history_cp ?? null) : null,
  );
  const [liveBlunders, setLiveBlunders] = useState<ChessBlunder[]>(
    () => game.chess_blunders ?? [],
  );
  const [analysisState, setAnalysisState] = useState<{
    status: "idle" | "analyzing" | "saving" | "done" | "error";
    completedSteps: number;
    totalSteps: number;
    error?: string;
  }>(() => ({
    status: hasCachedAnalysis ? "done" : "idle",
    completedSteps: 0,
    totalSteps: moves.length,
  }));

  // Lazy client-side Stockfish WASM analysis in Web Worker with clean cancellation
  useEffect(() => {
    if (analysisRunKey === 0) return;

    const abortController = new AbortController();
    const engine = new StockfishWorkerClient();

    const run = async () => {
      setAnalysisState({
        status: "analyzing",
        completedSteps: 0,
        totalSteps: moves.length,
      });

      try {
        const result = await analyzeGameInBrowser(
          engine,
          game.pgn,
          game.player_color,
          {
            depth: 14,
            signal: abortController.signal,
            onProgress: (progress) => {
              if (abortController.signal.aborted) return;
              setLiveEvals(progress.evalHistoryCp);
              setLiveBlunders(toDisplayBlunders(game.id, progress.blunders));
              setAnalysisState({
                status: "analyzing",
                completedSteps: progress.completedSteps,
                totalSteps: progress.totalSteps,
              });
            },
          },
        );

        if (abortController.signal.aborted) return;

        setLiveEvals(result.evalHistoryCp);
        setLiveBlunders(toDisplayBlunders(game.id, result.blunders));
        setAnalysisState({
          status: "saving",
          completedSteps: moves.length,
          totalSteps: moves.length,
        });

        const saveRes = await fetch(`/api/chess/games/${game.id}/analysis`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accuracy_estimate: result.accuracyEstimate,
            eval_history_cp: result.evalHistoryCp,
            blunders: result.blunders,
          }),
          signal: abortController.signal,
        });

        if (abortController.signal.aborted) return;

        if (!saveRes.ok) {
          const errBody = (await saveRes.json().catch(() => ({}))) as {
            error?: string;
          };
          setAnalysisState({
            status: "error",
            completedSteps: moves.length,
            totalSteps: moves.length,
            error:
              errBody.error ||
              "Analysen slutfördes men kunde inte sparas till Supabase.",
          });
          return;
        }

        const saved = (await saveRes.json()) as {
          accuracy_estimate: number | null;
          eval_history_cp: number[];
          blunders: ChessBlunder[];
        };

        setLiveEvals(saved.eval_history_cp);
        setLiveBlunders(saved.blunders);
        setAnalysisState({
          status: "done",
          completedSteps: moves.length,
          totalSteps: moves.length,
        });

        onAnalysisComplete?.({
          ...game,
          stockfish_analyzed: true,
          accuracy_estimate: saved.accuracy_estimate,
          eval_history_cp: saved.eval_history_cp,
          chess_blunders: saved.blunders,
        });
      } catch (err) {
        if (
          abortController.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        console.error("Stockfish WASM-analys misslyckades:", err);
        setAnalysisState({
          status: "error",
          completedSteps: 0,
          totalSteps: moves.length,
          error:
            err instanceof Error
              ? err.message
              : "Stockfish WASM-analys misslyckades.",
        });
      } finally {
        engine.terminate();
      }
    };

    void run();

    return () => {
      abortController.abort();
      engine.terminate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisRunKey, game.id]);

  const indexedBlunders = useMemo<IndexedBlunder[]>(() => {
    const rawBlunders = [...liveBlunders].sort(
      (a, b) => a.move_number - b.move_number,
    );

    return rawBlunders.map((b) => {
      const targetCore = fenCore(b.fen_before);
      let idx = positions.findIndex((p) => fenCore(p) === targetCore);

      if (idx === -1) {
        const estimated =
          (b.move_number - 1) * 2 + (game.player_color === "black" ? 1 : 0);
        idx = Math.max(0, Math.min(estimated, positions.length - 1));
      }

      let playedFrom: string | null = moves[idx]?.from ?? null;
      let playedTo: string | null = moves[idx]?.to ?? null;

      if (!playedFrom || !playedTo) {
        try {
          const temp = new Chess(positions[idx]);
          const parsed = temp.move(b.played_move_san);
          if (parsed) {
            playedFrom = parsed.from;
            playedTo = parsed.to;
          }
        } catch {
          // ignore
        }
      }

      return {
        ...b,
        halfMoveIndex: idx,
        playedFrom,
        playedTo,
      };
    });
  }, [game.player_color, liveBlunders, moves, positions]);

  const { evals, isEstimated } = useMemo(() => {
    if (liveEvals && liveEvals.length >= 2) {
      return { evals: liveEvals, isEstimated: false };
    }
    if (game.stockfish_analyzed) {
      return {
        evals: buildFallbackEvalSeries(game, positions.length, indexedBlunders),
        isEstimated: true,
      };
    }
    return {
      evals: new Array(Math.max(positions.length, 1)).fill(20) as number[],
      isEstimated: false,
    };
  }, [game, indexedBlunders, liveEvals, positions.length]);

  const maxIndex = Math.max(positions.length - 1, 0);
  const [currentMoveIndex, setCurrentMoveIndex] = useState<number>(() =>
    Math.max(0, Math.min(initialMoveIndex, maxIndex)),
  );

  // Refs for reading latest move index & mute flag inside event handlers without stale closures
  const currentMoveRef = useRef(currentMoveIndex);
  const isMutedRef = useRef(isMuted);
  useEffect(() => {
    currentMoveRef.current = currentMoveIndex;
  }, [currentMoveIndex]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const navigateToMove = useCallback(
    (targetIndex: number) => {
      const clamped = Math.max(0, Math.min(maxIndex, targetIndex));
      const prev = currentMoveRef.current;
      if (clamped === prev) return;

      currentMoveRef.current = clamped;
      setCurrentMoveIndex(clamped);

      if (!isMutedRef.current) {
        if (clamped > prev && clamped > 0) {
          const playedMove = moves[clamped - 1];
          if (playedMove) {
            playChessSound(getSoundForMove(playedMove));
          }
        } else {
          playChessSound("move");
        }
      }
    },
    [maxIndex, moves],
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        navigateToMove(currentMoveRef.current - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        navigateToMove(currentMoveRef.current + 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        navigateToMove(0);
      } else if (e.key === "End") {
        e.preventDefault();
        navigateToMove(maxIndex);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [maxIndex, navigateToMove, onClose]);

  const activeBlunder = useMemo(
    () =>
      indexedBlunders.find((b) => b.halfMoveIndex === currentMoveIndex) ?? null,
    [indexedBlunders, currentMoveIndex],
  );

  const activePlayedFrom = activeBlunder?.playedFrom ?? null;
  const activePlayedTo = activeBlunder?.playedTo ?? null;
  const activeBestMoveUci = activeBlunder?.best_move_uci ?? null;

  // Stable arrow reference so MemoizedChessboard never re-renders on unrelated eval updates
  const arrows = useMemo<Arrow[]>(() => {
    if (!activePlayedFrom && !activeBestMoveUci) return EMPTY_ARROWS;
    const list: Arrow[] = [];

    if (activePlayedFrom && activePlayedTo) {
      list.push({
        startSquare: activePlayedFrom,
        endSquare: activePlayedTo,
        color: "#dc2626", // Red: played move
      });
    }

    if (
      activeBestMoveUci &&
      activeBestMoveUci !== "(none)" &&
      activeBestMoveUci.length >= 4
    ) {
      list.push({
        startSquare: activeBestMoveUci.slice(0, 2),
        endSquare: activeBestMoveUci.slice(2, 4),
        color: "#16a34a", // Green: Stockfish best move
      });
    }

    return list.length > 0 ? list : EMPTY_ARROWS;
  }, [activeBestMoveUci, activePlayedFrom, activePlayedTo]);

  const lastPlayedMove =
    currentMoveIndex > 0 ? moves[currentMoveIndex - 1] : null;
  const currentEvalCp =
    evals[Math.min(currentMoveIndex, evals.length - 1)] ?? 0;
  const whitePercent = cpToWhitePercent(currentEvalCp);
  const blackPercent = 100 - whitePercent;
  const evalLabel = formatEvalCp(currentEvalCp);
  const isWhiteBottom = game.player_color === "white";

  // Build SVG points for the live evaluation graph
  const graphData = useMemo(() => {
    const totalPoints = Math.max(positions.length, 2);
    const evaluatedCount = Math.min(evals.length, totalPoints);
    const width = 400;
    const height = 56;

    const coords: { x: number; y: number }[] = [];
    for (let i = 0; i < evaluatedCount; i++) {
      const x = (i / (totalPoints - 1)) * width;
      const pct = cpToWhitePercent(evals[i] ?? 0);
      const y = height - (pct / 100) * height;
      coords.push({ x, y });
    }

    const linePath = coords
      .map(
        (pt, idx) =>
          `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`,
      )
      .join(" ");

    const areaPath =
      coords.length > 0
        ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height} L${coords[0].x.toFixed(1)},${height} Z`
        : "";

    const cursorX = (currentMoveIndex / (totalPoints - 1)) * width;
    const cursorPct = cpToWhitePercent(currentEvalCp);
    const cursorY = height - (cursorPct / 100) * height;

    return { width, height, linePath, areaPath, cursorX, cursorY };
  }, [currentEvalCp, currentMoveIndex, evals, positions.length]);

  const isAnalyzing =
    analysisState.status === "analyzing" || analysisState.status === "saving";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replay-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-3xl border border-gray-200 max-w-6xl w-full overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 bg-gray-50/70 gap-3">
          <div className="min-w-0">
            <h2
              id="replay-modal-title"
              className="text-base sm:text-lg font-extrabold text-gray-900 truncate"
            >
              Parti mot {game.opponent_username || "Okänd motståndare"}
              {game.opponent_rating ? ` (${game.opponent_rating})` : ""}
            </h2>
            <p className="text-xs text-gray-500 truncate mt-0.5">
              {game.opening_name || "Okänd öppning"} · Spelade som{" "}
              {game.player_color === "white" ? "Vit" : "Svart"} ·{" "}
              {game.time_class}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isAnalyzing && (
              <button
                type="button"
                onClick={() => setAnalysisRunKey((k) => k + 1)}
                title="Kör om fullständig Stockfish WASM-analys (djup 14) och uppdatera cachen i Supabase"
                className="text-xs font-semibold text-gray-600 hover:text-gray-900 bg-white border border-gray-200 hover:bg-gray-50 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
              >
                ⚡ Analysera om
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Stäng"
              className="w-9 h-9 rounded-xl border border-gray-200 bg-white text-gray-600 hover:text-gray-900 hover:bg-gray-50 font-bold text-sm flex items-center justify-center shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Main body */}
        <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
          {/* Left: Eval bar + Isolated Memoized Chessboard + Controls + Live Eval Graph */}
          <div className="flex flex-col items-center space-y-3">
            {/* Mobile horizontal evaluation bar */}
            <div className="sm:hidden w-full max-w-[640px] space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-600">
                <span>
                  Eval:{" "}
                  <span className="text-gray-900 tabular-nums">{evalLabel}</span>
                </span>
                {isAnalyzing ? (
                  <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md tabular-nums">
                    Stockfish WASM: {analysisState.completedSteps}/
                    {analysisState.totalSteps}
                  </span>
                ) : isEstimated ? (
                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    Uppskattad eval
                  </span>
                ) : null}
              </div>
              <div
                className="relative h-4 w-full rounded-lg overflow-hidden border border-gray-300 bg-slate-800 flex"
                aria-label={`Utvärdering ${evalLabel}`}
              >
                {isWhiteBottom ? (
                  <>
                    <div
                      className="h-full bg-white transition-[width] duration-150"
                      style={{ width: `${whitePercent}%` }}
                    />
                    <div
                      className="h-full bg-slate-800 transition-[width] duration-150"
                      style={{ width: `${blackPercent}%` }}
                    />
                  </>
                ) : (
                  <>
                    <div
                      className="h-full bg-slate-800 transition-[width] duration-150"
                      style={{ width: `${blackPercent}%` }}
                    />
                    <div
                      className="h-full bg-white transition-[width] duration-150"
                      style={{ width: `${whitePercent}%` }}
                    />
                  </>
                )}
                <div className="absolute inset-y-0 left-1/2 w-px bg-gray-400/70 pointer-events-none" />
              </div>
            </div>

            {/* Desktop: Vertical evaluation bar beside isolated chessboard */}
            <div className="w-full flex items-stretch justify-center gap-3">
              <div
                className="hidden sm:flex flex-col w-8 rounded-xl overflow-hidden border border-gray-300 bg-slate-800 relative shrink-0 select-none"
                title={
                  isEstimated
                    ? `Uppskattad utvärdering (äldre parti): ${evalLabel}`
                    : `Stockfish-utvärdering: ${evalLabel}`
                }
                aria-label={`Utvärdering ${evalLabel}`}
              >
                {isWhiteBottom ? (
                  <>
                    <div
                      className="w-full bg-slate-800 transition-[height] duration-150 flex items-start justify-center pt-1.5"
                      style={{ height: `${blackPercent}%` }}
                    >
                      {currentEvalCp < 0 && (
                        <span className="text-[10px] font-extrabold text-white tabular-nums leading-none">
                          {evalLabel}
                        </span>
                      )}
                    </div>
                    <div
                      className="w-full bg-white transition-[height] duration-150 flex items-end justify-center pb-1.5"
                      style={{ height: `${whitePercent}%` }}
                    >
                      {currentEvalCp >= 0 && (
                        <span className="text-[10px] font-extrabold text-slate-900 tabular-nums leading-none">
                          {evalLabel}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="w-full bg-white transition-[height] duration-150 flex items-start justify-center pt-1.5"
                      style={{ height: `${whitePercent}%` }}
                    >
                      {currentEvalCp >= 0 && (
                        <span className="text-[10px] font-extrabold text-slate-900 tabular-nums leading-none">
                          {evalLabel}
                        </span>
                      )}
                    </div>
                    <div
                      className="w-full bg-slate-800 transition-[height] duration-150 flex items-end justify-center pb-1.5"
                      style={{ height: `${blackPercent}%` }}
                    >
                      {currentEvalCp < 0 && (
                        <span className="text-[10px] font-extrabold text-white tabular-nums leading-none">
                          {evalLabel}
                        </span>
                      )}
                    </div>
                  </>
                )}
                <div className="absolute inset-x-0 top-1/2 h-px bg-gray-400/70 pointer-events-none" />
              </div>

              <MemoizedChessboard
                boardId={`replay-board-${game.id}`}
                position={positions[currentMoveIndex]}
                boardOrientation={game.player_color}
                arrows={arrows}
                animationsEnabled={animationsEnabled}
              />
            </div>

            {/* Stable playback controls + Sound/Animation toggles + Live Eval Graph */}
            <div className="w-full max-w-[min(64vh,640px)] sm:pl-11 space-y-2.5">
              <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-2xl p-2 h-[52px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigateToMove(0)}
                    disabled={currentMoveIndex === 0}
                    title="Första draget (Home)"
                    className="px-2.5 sm:px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    ⏮
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToMove(currentMoveIndex - 1)}
                    disabled={currentMoveIndex === 0}
                    title="Föregående drag (←)"
                    className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    ◀
                    <span className="hidden sm:inline ml-1">Föregående</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToMove(currentMoveIndex + 1)}
                    disabled={currentMoveIndex >= maxIndex}
                    title="Nästa drag (→)"
                    className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    <span className="hidden sm:inline mr-1">Nästa</span>▶
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToMove(maxIndex)}
                    disabled={currentMoveIndex >= maxIndex}
                    title="Sista draget (End)"
                    className="px-2.5 sm:px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    ⏭
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={toggleMuted}
                    aria-pressed={isMuted}
                    title={isMuted ? "Slå på dragljud" : "Stäng av dragljud"}
                    className={`px-2.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      isMuted
                        ? "bg-gray-100 border-gray-200 text-gray-400"
                        : "bg-white border-gray-200 text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {isMuted ? "🔇" : "🔊"}
                  </button>
                  <button
                    type="button"
                    onClick={toggleAnimations}
                    aria-pressed={animationsEnabled}
                    title={
                      animationsEnabled
                        ? "Stäng av pjäsanimationer (0 ms för maximal respons)"
                        : "Slå på snabba pjäsanimationer (90 ms)"
                    }
                    className={`px-2.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      animationsEnabled
                        ? "bg-white border-gray-200 text-gray-700 hover:bg-gray-100"
                        : "bg-amber-50 border-amber-200 text-amber-800"
                    }`}
                  >
                    {animationsEnabled ? "🎞️" : "⚡0ms"}
                  </button>

                  <span className="text-xs font-bold text-gray-600 pl-1 pr-1.5 whitespace-nowrap min-w-[78px] text-right tabular-nums">
                    {currentMoveIndex === 0
                      ? "Start"
                      : `${lastPlayedMove?.moveNumber}.${lastPlayedMove?.color === "b" ? ".." : ""} ${lastPlayedMove?.san}`}
                  </span>
                </div>
              </div>

              {/* Fixed-height interactive live SVG Eval Graph (zero CLS) */}
              <div className="bg-slate-800 rounded-xl border border-gray-200 overflow-hidden h-[64px] relative">
                <svg
                  viewBox={`0 0 ${graphData.width} ${graphData.height}`}
                  preserveAspectRatio="none"
                  className="w-full h-full cursor-pointer block"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(
                      0,
                      Math.min(1, (e.clientX - rect.left) / rect.width),
                    );
                    const targetIdx = Math.round(ratio * maxIndex);
                    navigateToMove(targetIdx);
                  }}
                >
                  {graphData.areaPath && (
                    <path d={graphData.areaPath} fill="#f8fafc" opacity="0.92" />
                  )}
                  <line
                    x1="0"
                    y1={graphData.height / 2}
                    x2={graphData.width}
                    y2={graphData.height / 2}
                    stroke="#94a3b8"
                    strokeWidth="0.8"
                    strokeDasharray="3 3"
                  />
                  {graphData.linePath && (
                    <path
                      d={graphData.linePath}
                      fill="none"
                      stroke="#2563eb"
                      strokeWidth="1.6"
                    />
                  )}
                  <line
                    x1={graphData.cursorX}
                    y1="0"
                    x2={graphData.cursorX}
                    y2={graphData.height}
                    stroke="#ef4444"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={graphData.cursorX}
                    cy={graphData.cursorY}
                    r="3"
                    fill="#ef4444"
                  />
                </svg>

                {isAnalyzing && (
                  <div className="absolute top-1.5 right-2 bg-slate-900/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums pointer-events-none">
                    {analysisState.status === "saving"
                      ? "Sparar till Supabase..."
                      : `Stockfish WASM ${analysisState.completedSteps}/${analysisState.totalSteps}`}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Fixed-height active blunder detail panel + scrollable blunder list */}
          <div className="flex flex-col gap-3 lg:h-[min(64vh+126px,766px)]">
            <div
              className={`h-[116px] shrink-0 rounded-2xl border p-3.5 overflow-y-auto transition-colors ${
                activeBlunder
                  ? severityMeta(activeBlunder.severity).row
                  : "border-gray-100 bg-gray-50/70"
              }`}
            >
              {activeBlunder ? (
                <div className="text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md border font-bold ${severityMeta(activeBlunder.severity).badge}`}
                    >
                      {severityMeta(activeBlunder.severity).label} · Drag{" "}
                      {activeBlunder.move_number}
                    </span>
                    <span className="font-bold text-gray-700 tabular-nums">
                      -{(activeBlunder.eval_swing_cp / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-gray-800 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                      Spelat: <code>{activeBlunder.played_move_san}</code>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-green-600" />
                      Bäst:{" "}
                      <code>
                        {activeBlunder.best_move_san ||
                          activeBlunder.best_move_uci}
                      </code>
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 tabular-nums">
                    Värdering: {formatEvalCp(activeBlunder.eval_before_cp)} →{" "}
                    {formatEvalCp(activeBlunder.eval_after_cp)}
                  </p>
                </div>
              ) : (
                <div className="h-full flex flex-col justify-center gap-1.5 text-xs text-gray-500">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-700">
                      Ställningsinfo
                    </span>
                    <span className="font-extrabold text-gray-800 tabular-nums">
                      Eval: {evalLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    {isAnalyzing
                      ? `Stockfish WASM analyserar partiet lokalt i din webbläsare (${analysisState.completedSteps}/${analysisState.totalSteps} halvdrag)...`
                      : analysisState.status === "error"
                        ? analysisState.error
                        : "Inget registrerat misstag på detta drag. Klicka på grafen eller ett misstag nedan för att hoppa dit."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col border border-gray-100 rounded-2xl bg-gray-50/50 overflow-hidden flex-1 min-h-[240px]">
              <div className="px-4 py-3 border-b border-gray-100 bg-white flex items-center justify-between gap-2 shrink-0">
                <h3 className="text-sm font-extrabold text-gray-900">
                  Stockfish-misstag ({indexedBlunders.length})
                </h3>
                <a
                  href={game.chess_com_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 shrink-0"
                >
                  Chess.com ↗
                </a>
              </div>

              {isEstimated && !isAnalyzing && (
                <div className="px-4 py-2 bg-amber-50/80 border-b border-amber-100 text-[11px] text-amber-800 font-medium shrink-0">
                  Äldre parti utan full eval-historik — klicka{" "}
                  <strong>Analysera om</strong> för full WASM-analys.
                </div>
              )}

              {indexedBlunders.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">
                  {isAnalyzing
                    ? "Letar efter misstag med Stockfish WASM..."
                    : "Inga registrerade blunders eller misstag i detta parti!"}
                </div>
              ) : (
                <ul className="p-3 space-y-2 overflow-y-auto flex-1">
                  {indexedBlunders.map((b) => {
                    const meta = severityMeta(b.severity);
                    const isActive = currentMoveIndex === b.halfMoveIndex;

                    return (
                      <li key={b.id}>
                        <button
                          type="button"
                          onClick={() => navigateToMove(b.halfMoveIndex)}
                          className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                            isActive
                              ? "bg-blue-50 border-blue-400 ring-2 ring-blue-500/20"
                              : "bg-white border-gray-100 hover:border-gray-300"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-extrabold text-gray-900">
                              Drag {b.move_number}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border tabular-nums ${meta.badge}`}
                            >
                              {meta.label} (-{(b.eval_swing_cp / 100).toFixed(2)}
                              )
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-gray-600">
                            <span>
                              Spelat:{" "}
                              <strong className="text-red-700">
                                {b.played_move_san}
                              </strong>
                            </span>
                            <span>
                              Bäst:{" "}
                              <strong className="text-emerald-700">
                                {b.best_move_san || b.best_move_uci}
                              </strong>
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
