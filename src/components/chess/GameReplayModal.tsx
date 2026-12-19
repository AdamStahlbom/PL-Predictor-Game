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
  const pawns = (cp / 100).toFixed(2);
  return cp > 0 ? `+${pawns}` : pawns;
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replay-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-3xl border border-gray-100 shadow-2xl max-w-4xl w-full overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gray-50/70">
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

        {/* Main body */}
        <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6">
          {/* Left: Chessboard + Controls */}
          <div className="space-y-4">
            <div className="max-w-[480px] mx-auto w-full rounded-xl overflow-hidden shadow-md border border-gray-200">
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

            {/* Playback controls */}
            <div className="max-w-[480px] mx-auto w-full space-y-3">
              <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-2xl p-2">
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

                <span className="text-xs font-bold text-gray-500 pr-2 whitespace-nowrap">
                  {currentMoveIndex === 0
                    ? "Start"
                    : `${lastPlayedMove?.moveNumber}.${lastPlayedMove?.color === "b" ? ".." : ""} ${lastPlayedMove?.san}`}
                </span>
              </div>

              <p className="text-[11px] text-gray-400 text-center">
                Tips: Använd ← / → piltangenterna för att stega mellan dragen.
              </p>

              {/* Active blunder callout */}
              {activeBlunder && (
                <div
                  className={`rounded-2xl border p-3.5 text-xs space-y-2 ${severityMeta(activeBlunder.severity).row}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md border font-bold ${severityMeta(activeBlunder.severity).badge}`}
                    >
                      {severityMeta(activeBlunder.severity).label} · Drag{" "}
                      {activeBlunder.move_number}
                    </span>
                    <span className="font-bold text-gray-700">
                      Tapp: -{(activeBlunder.eval_swing_cp / 100).toFixed(2)} (
                      {formatEvalCp(activeBlunder.eval_before_cp)} →{" "}
                      {formatEvalCp(activeBlunder.eval_after_cp)})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-gray-800 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                      Spelat: <code>{activeBlunder.played_move_san}</code>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-green-600" />
                      Stockfish:{" "}
                      <code>
                        {activeBlunder.best_move_san ||
                          activeBlunder.best_move_uci}
                      </code>
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Blunders jump list */}
          <div className="flex flex-col border border-gray-100 rounded-2xl bg-gray-50/50 overflow-hidden max-h-[540px]">
            <div className="px-4 py-3 border-b border-gray-100 bg-white flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-gray-900">
                Stockfish-misstag ({indexedBlunders.length})
              </h3>
              <a
                href={game.chess_com_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                Chess.com ↗
              </a>
            </div>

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
                        className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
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
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${meta.badge}`}
                          >
                            {meta.label} (-{(b.eval_swing_cp / 100).toFixed(2)})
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
  );
}
