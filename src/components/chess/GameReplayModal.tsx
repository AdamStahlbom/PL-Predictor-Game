"use client";

import { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard, type Arrow } from "react-chessboard";
import type { ChessBlunder, ChessGameWithBlunders } from "@/types/chess";

interface GameReplayModalProps {
  game: ChessGameWithBlunders;
  initialMoveIndex?: number;
  onClose: () => void;
}

interface ParsedMove {
  san: string;
  from: string;
  to: string;
  color: "w" | "b";
  moveNumber: number;
}

interface IndexedBlunder extends ChessBlunder {
  halfMoveIndex: number;
  playedFrom: string | null;
  playedTo: string | null;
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

function buildEvalSeries(
  game: ChessGameWithBlunders,
  totalPositions: number,
  indexedBlunders: IndexedBlunder[],
): { evals: number[]; isEstimated: boolean } {
  const safeLength = Math.max(totalPositions, 1);

  // Primary source: full per-half-move Stockfish evaluation history
  if (
    Array.isArray(game.eval_history_cp) &&
    game.eval_history_cp.length >= 2
  ) {
    const raw = game.eval_history_cp;
    const result: number[] = [];
    let last = 20;
    for (let i = 0; i < safeLength; i++) {
      const val = raw[i];
      if (typeof val === "number" && Number.isFinite(val)) {
        last = val;
      }
      result.push(last);
    }
    return { evals: result, isEstimated: false };
  }

  // Fallback for older games without eval_history_cp:
  // Interpolate from known blunder swings + match result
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

  return { evals, isEstimated: true };
}

export default function GameReplayModal({
  game,
  initialMoveIndex = 0,
  onClose,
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
        });
      }
    } catch (err) {
      console.error("Kunde inte parsa PGN för uppspelning:", err);
    }

    return { positions: posList, moves: moveList };
  }, [game.pgn]);

  const indexedBlunders = useMemo<IndexedBlunder[]>(() => {
    const rawBlunders = [...(game.chess_blunders ?? [])].sort(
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
  }, [game.chess_blunders, game.player_color, moves, positions]);

  const { evals, isEstimated } = useMemo(
    () => buildEvalSeries(game, positions.length, indexedBlunders),
    [game, positions.length, indexedBlunders],
  );

  const [currentMoveIndex, setCurrentMoveIndex] = useState<number>(() =>
    Math.max(0, Math.min(initialMoveIndex, Math.max(positions.length - 1, 0))),
  );

  const maxIndex = Math.max(positions.length - 1, 0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentMoveIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentMoveIndex((prev) => Math.min(maxIndex, prev + 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        setCurrentMoveIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setCurrentMoveIndex(maxIndex);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [maxIndex, onClose]);

  const activeBlunder = useMemo(
    () => indexedBlunders.find((b) => b.halfMoveIndex === currentMoveIndex) ?? null,
    [indexedBlunders, currentMoveIndex],
  );

  const arrows = useMemo<Arrow[]>(() => {
    if (!activeBlunder) return [];
    const list: Arrow[] = [];

    if (activeBlunder.playedFrom && activeBlunder.playedTo) {
      list.push({
        startSquare: activeBlunder.playedFrom,
        endSquare: activeBlunder.playedTo,
        color: "#dc2626", // Red: played move
      });
    }

    if (
      activeBlunder.best_move_uci &&
      activeBlunder.best_move_uci !== "(none)" &&
      activeBlunder.best_move_uci.length >= 4
    ) {
      list.push({
        startSquare: activeBlunder.best_move_uci.slice(0, 2),
        endSquare: activeBlunder.best_move_uci.slice(2, 4),
        color: "#16a34a", // Green: Stockfish best move
      });
    }

    return list;
  }, [activeBlunder]);

  const lastPlayedMove = currentMoveIndex > 0 ? moves[currentMoveIndex - 1] : null;
  const currentEvalCp = evals[currentMoveIndex] ?? 0;
  const whitePercent = cpToWhitePercent(currentEvalCp);
  const blackPercent = 100 - whitePercent;
  const evalLabel = formatEvalCp(currentEvalCp);
  const isWhiteBottom = game.player_color === "white";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replay-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-3xl border border-gray-100 shadow-2xl max-w-6xl w-full overflow-hidden my-auto">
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
          <button
            type="button"
            onClick={onClose}
            aria-label="Stäng"
            className="w-9 h-9 rounded-xl border border-gray-200 bg-white text-gray-600 hover:text-gray-900 hover:bg-gray-50 font-bold text-sm flex items-center justify-center shrink-0 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Main body: Large board + eval bar on left, fixed-height detail + blunder list on right */}
        <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
          {/* Left: Eval bar + Large Chessboard + Stable Controls */}
          <div className="flex flex-col items-center space-y-3.5">
            {/* Mobile horizontal evaluation bar */}
            <div className="sm:hidden w-full max-w-[680px] space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-600">
                <span>
                  Eval:{" "}
                  <span className="text-gray-900 tabular-nums">{evalLabel}</span>
                </span>
                {isEstimated && (
                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    Uppskattad eval (äldre parti)
                  </span>
                )}
              </div>
              <div
                className="relative h-4 w-full rounded-lg overflow-hidden border border-gray-300 bg-slate-800 flex"
                aria-label={`Utvärdering ${evalLabel}`}
              >
                {isWhiteBottom ? (
                  <>
                    <div
                      className="h-full bg-white transition-all duration-300 ease-out"
                      style={{ width: `${whitePercent}%` }}
                    />
                    <div
                      className="h-full bg-slate-800 transition-all duration-300 ease-out"
                      style={{ width: `${blackPercent}%` }}
                    />
                  </>
                ) : (
                  <>
                    <div
                      className="h-full bg-slate-800 transition-all duration-300 ease-out"
                      style={{ width: `${blackPercent}%` }}
                    />
                    <div
                      className="h-full bg-white transition-all duration-300 ease-out"
                      style={{ width: `${whitePercent}%` }}
                    />
                  </>
                )}
                <div className="absolute inset-y-0 left-1/2 w-px bg-gray-400/70 pointer-events-none" />
              </div>
            </div>

            {/* Desktop: Vertical evaluation bar beside large chessboard */}
            <div className="w-full flex items-stretch justify-center gap-3">
              {/* Vertical eval bar (sm+) */}
              <div
                className="hidden sm:flex flex-col w-8 rounded-xl overflow-hidden border border-gray-300 bg-slate-800 relative shrink-0 select-none shadow-xs"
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
                      className="w-full bg-slate-800 transition-all duration-300 ease-out flex items-start justify-center pt-1.5"
                      style={{ height: `${blackPercent}%` }}
                    >
                      {currentEvalCp < 0 && (
                        <span className="text-[10px] font-extrabold text-white tabular-nums leading-none">
                          {evalLabel}
                        </span>
                      )}
                    </div>
                    <div
                      className="w-full bg-white transition-all duration-300 ease-out flex items-end justify-center pb-1.5"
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
                      className="w-full bg-white transition-all duration-300 ease-out flex items-start justify-center pt-1.5"
                      style={{ height: `${whitePercent}%` }}
                    >
                      {currentEvalCp >= 0 && (
                        <span className="text-[10px] font-extrabold text-slate-900 tabular-nums leading-none">
                          {evalLabel}
                        </span>
                      )}
                    </div>
                    <div
                      className="w-full bg-slate-800 transition-all duration-300 ease-out flex items-end justify-center pb-1.5"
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
                {/* Center 0.0 reference line */}
                <div className="absolute inset-x-0 top-1/2 h-px bg-gray-400/70 pointer-events-none" />
              </div>

              {/* Responsive large chessboard */}
              <div className="w-full max-w-[min(68vh,680px)] aspect-square rounded-xl overflow-hidden shadow-md border border-gray-200">
                <Chessboard
                  options={{
                    id: `replay-board-${game.id}`,
                    position: positions[currentMoveIndex],
                    boardOrientation: game.player_color,
                    arrows,
                    allowDragging: false,
                    allowDrawingArrows: false,
                    clearArrowsOnPositionChange: false,
                    animationDurationInMs: 180,
                  }}
                />
              </div>
            </div>

            {/* Stable playback controls (fixed height & tabular move label -> zero shift) */}
            <div className="w-full max-w-[min(68vh,680px)] sm:pl-11 space-y-1.5">
              <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-2xl p-2 h-[52px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCurrentMoveIndex(0)}
                    disabled={currentMoveIndex === 0}
                    title="Första draget (Home)"
                    className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    ⏮
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentMoveIndex((prev) => Math.max(0, prev - 1))
                    }
                    disabled={currentMoveIndex === 0}
                    title="Föregående drag (←)"
                    className="px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    ◀ Föregående
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentMoveIndex((prev) => Math.min(maxIndex, prev + 1))
                    }
                    disabled={currentMoveIndex >= maxIndex}
                    title="Nästa drag (→)"
                    className="px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    Nästa ▶
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentMoveIndex(maxIndex)}
                    disabled={currentMoveIndex >= maxIndex}
                    title="Sista draget (End)"
                    className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs font-bold cursor-pointer"
                  >
                    ⏭
                  </button>
                </div>

                <span className="text-xs font-bold text-gray-600 pr-2 whitespace-nowrap min-w-[96px] text-right tabular-nums">
                  {currentMoveIndex === 0
                    ? "Start"
                    : `${lastPlayedMove?.moveNumber}.${lastPlayedMove?.color === "b" ? ".." : ""} ${lastPlayedMove?.san}`}
                </span>
              </div>

              <p className="text-[11px] text-gray-400 text-center">
                Tips: Använd ← / → piltangenterna för att stega mellan dragen.
              </p>
            </div>
          </div>

          {/* Right: Fixed-height active blunder detail panel + scrollable blunder list */}
          <div className="flex flex-col gap-3 lg:h-[min(68vh,680px)]">
            {/* Fixed-height blunder detail box (zero CLS when stepping moves) */}
            <div
              className={`h-[112px] shrink-0 rounded-2xl border p-3.5 overflow-y-auto transition-colors ${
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
                    Inget registrerat misstag på detta drag. Klicka på ett
                    misstag nedan för att hoppa direkt dit och se pilarna.
                  </p>
                </div>
              )}
            </div>

            {/* Scrollable blunders list */}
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

              {isEstimated && (
                <div className="px-4 py-2 bg-amber-50/80 border-b border-amber-100 text-[11px] text-amber-800 font-medium shrink-0">
                  Äldre parti utan full eval-historik — stapeln uppskattas från
                  blunders och slutresultat.
                </div>
              )}

              {indexedBlunders.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">
                  Inga registrerade blunders eller misstag i detta parti!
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
                          onClick={() => setCurrentMoveIndex(b.halfMoveIndex)}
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
