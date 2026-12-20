"use client";

import { useState } from "react";
import type { ChessBlunder, ChessGameWithBlunders } from "@/types/chess";
import GameReplayModal from "./GameReplayModal";

interface ChessGamesListProps {
  games: ChessGameWithBlunders[];
}

function resultBadge(result: ChessGameWithBlunders["result"]) {
  if (result === "win") {
    return {
      label: "Vinst",
      cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
    };
  }
  if (result === "loss") {
    return {
      label: "Förlust",
      cls: "bg-red-100 text-red-700 border-red-200",
    };
  }
  return {
    label: "Remi",
    cls: "bg-gray-100 text-gray-700 border-gray-200",
  };
}

function severityBadge(severity: ChessBlunder["severity"]) {
  if (severity === "blunder") {
    return {
      label: "Blunder",
      cls: "bg-red-100 text-red-700 border-red-200",
    };
  }
  if (severity === "mistake") {
    return {
      label: "Misstag",
      cls: "bg-amber-100 text-amber-800 border-amber-200",
    };
  }
  return {
    label: "Oexakt",
    cls: "bg-sky-100 text-sky-700 border-sky-200",
  };
}

export default function ChessGamesList({ games }: ChessGamesListProps) {
  const [analyzedOverrides, setAnalyzedOverrides] = useState<
    Record<string, ChessGameWithBlunders>
  >({});
  const [expandedGames, setExpandedGames] = useState<Record<string, boolean>>(
    {},
  );
  const [replayState, setReplayState] = useState<{
    gameId: string;
    moveIndex?: number;
  } | null>(null);

  const localGames = games.map((g) => analyzedOverrides[g.id] ?? g);

  const toggleExpand = (gameId: string) => {
    setExpandedGames((prev) => ({ ...prev, [gameId]: !prev[gameId] }));
  };

  const handleAnalysisComplete = (updatedGame: ChessGameWithBlunders) => {
    setAnalyzedOverrides((prev) => ({
      ...prev,
      [updatedGame.id]: updatedGame,
    }));
  };

  const activeReplayGame = replayState
    ? (localGames.find((g) => g.id === replayState.gameId) ?? null)
    : null;

  if (localGames.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center shadow-sm">
        <p className="text-sm text-gray-500">
          Inga schackpartier hittades ännu. Klicka på{" "}
          <strong>Synka partier</strong> högst upp för att hämta dina partier
          från Chess.com.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3">
        {localGames.map((game) => {
          const isExpanded = Boolean(expandedGames[game.id]);
          const res = resultBadge(game.result);
          const blunders = [...(game.chess_blunders ?? [])].sort(
            (a, b) => a.move_number - b.move_number,
          );
          const formattedDate = new Date(game.played_at).toLocaleDateString(
            "sv-SE",
            {
              day: "numeric",
              month: "short",
              year: "numeric",
            },
          );

          return (
            <div
              key={game.id}
              className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden hover:shadow-md transition-shadow"
            >
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-xs font-extrabold px-2.5 py-0.5 rounded-lg border ${res.cls}`}
                    >
                      {res.label}
                    </span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-gray-100 text-gray-700 capitalize">
                      {game.time_class}
                    </span>
                    <span className="text-xs text-gray-500">
                      {game.player_color === "white" ? "⬜ Vit" : "⬛ Svart"}
                      {game.player_rating ? ` (${game.player_rating})` : ""}
                    </span>
                    {!game.stockfish_analyzed && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                        Ej analyserad
                      </span>
                    )}
                    <span className="text-xs text-gray-400">
                      {formattedDate}
                    </span>
                  </div>

                  <p className="text-sm sm:text-base font-bold text-gray-900 truncate">
                    vs {game.opponent_username || "Okänd motståndare"}
                    {game.opponent_rating ? (
                      <span className="font-semibold text-gray-500">
                        {" "}
                        ({game.opponent_rating})
                      </span>
                    ) : null}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <span className="truncate">
                      {game.opening_name || "Okänd öppning"}
                    </span>
                    {game.accuracy_estimate !== null && (
                      <span className="text-gray-400">
                        · ~{Number(game.accuracy_estimate).toFixed(0)}%
                        träffsäkerhet
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setReplayState({ gameId: game.id, moveIndex: 0 })
                    }
                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition-colors shadow-xs cursor-pointer"
                  >
                    {game.stockfish_analyzed
                      ? "♟️ Spela upp"
                      : "⚡ Analysera & spela upp"}
                  </button>
                  <a
                    href={game.chess_com_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 font-semibold text-xs px-3 py-2 rounded-xl transition-colors"
                  >
                    Chess.com ↗
                  </a>
                </div>
              </div>

              {/* Expandable blunders section */}
              <div className="border-t border-gray-50 bg-gray-50/50">
                <button
                  type="button"
                  onClick={() => toggleExpand(game.id)}
                  className="w-full py-2.5 text-xs font-semibold text-gray-500 hover:text-gray-800 flex justify-center items-center gap-2 transition-colors cursor-pointer"
                >
                  {!game.stockfish_analyzed
                    ? "⚡ Öppna partiet för att köra Stockfish-analys i webbläsaren"
                    : isExpanded
                      ? `▲ Dölj misstag (${blunders.length})`
                      : `▼ Visa Stockfish-misstag (${blunders.length})`}
                </button>

                {isExpanded && game.stockfish_analyzed && (
                  <div className="px-4 sm:px-5 pb-4 pt-1">
                    {blunders.length === 0 ? (
                      <p className="text-xs text-gray-500 text-center bg-white border border-gray-100 rounded-xl p-3">
                        Inga registrerade blunders eller misstag i detta parti.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {blunders.map((b) => {
                          const sev = severityBadge(b.severity);
                          const estimatedHalfMove =
                            (b.move_number - 1) * 2 +
                            (game.player_color === "black" ? 1 : 0);

                          return (
                            <li
                              key={b.id}
                              className="flex flex-wrap items-center justify-between gap-2 bg-white border border-gray-100 rounded-xl px-3.5 py-2.5 text-xs shadow-2xs"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`font-bold px-2 py-0.5 rounded-md border ${sev.cls}`}
                                >
                                  {sev.label}
                                </span>
                                <span className="font-bold text-gray-900">
                                  Drag {b.move_number}
                                </span>
                                <span className="text-gray-600">
                                  Spelat:{" "}
                                  <strong className="text-red-700">
                                    {b.played_move_san}
                                  </strong>
                                </span>
                                <span className="text-gray-400">→</span>
                                <span className="text-gray-600">
                                  Stockfish:{" "}
                                  <strong className="text-emerald-700">
                                    {b.best_move_san || b.best_move_uci}
                                  </strong>
                                </span>
                              </div>

                              <div className="flex items-center gap-2.5">
                                <span className="font-bold text-gray-700 bg-gray-100 px-2 py-0.5 rounded-md">
                                  -{b.eval_swing_cp} cp
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplayState({
                                      gameId: game.id,
                                      moveIndex: estimatedHalfMove,
                                    })
                                  }
                                  className="font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                                >
                                  Visa på brädet →
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {activeReplayGame && replayState && (
        <GameReplayModal
          key={activeReplayGame.id}
          game={activeReplayGame}
          initialMoveIndex={replayState.moveIndex}
          onClose={() => setReplayState(null)}
          onAnalysisComplete={handleAnalysisComplete}
        />
      )}
    </>
  );
}
