"use client";

import { useState } from "react";
import { StandingRow, TableLeaderboardEntry } from "@/types";
import { getFallbackAvatar } from "@/utils/avatar";

interface SluttabellLeaderboardProps {
  entries: TableLeaderboardEntry[];
  standings: StandingRow[];
  hasStandings: boolean;
}

export default function SluttabellLeaderboard({
  entries,
  standings,
  hasStandings,
}: SluttabellLeaderboardProps) {
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>(
    {},
  );
  const [showLiveTable, setShowLiveTable] = useState(false);

  const toggleUser = (userId: string) => {
    setExpandedUsers((prev) => ({
      ...prev,
      [userId]: !prev[userId],
    }));
  };

  return (
    <div className="space-y-4">
      {/* Scoring legend & optional live table toggle */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Exakt rätt: +3p
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              1 ifrån: +1p
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-100 text-gray-600 border border-gray-200">
              <span className="w-2 h-2 rounded-full bg-gray-400" />
              2+ ifrån: 0p
            </span>
          </div>

          {hasStandings && (
            <button
              type="button"
              onClick={() => setShowLiveTable((prev) => !prev)}
              className="text-xs font-bold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer"
            >
              {showLiveTable
                ? "▲ Dölj aktuell PL-tabell"
                : "▼ Visa aktuell PL-tabell"}
            </button>
          )}
        </div>

        {showLiveTable && hasStandings && (
          <div className="border-t border-gray-100 bg-gray-50/50 px-4 py-3">
            <div className="space-y-1.5">
              <div className="grid grid-cols-[2rem_1fr_2.5rem_2.5rem_3rem] items-center px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                <span>#</span>
                <span>Lag</span>
                <span className="text-right">M</span>
                <span className="text-right">+/-</span>
                <span className="text-right">P</span>
              </div>
              {standings.map((team) => (
                <div
                  key={team.team_id}
                  className="grid grid-cols-[2rem_1fr_2.5rem_2.5rem_3rem] items-center bg-white border border-gray-100 rounded-xl px-2.5 py-2 text-sm shadow-xs"
                >
                  <span className="font-bold text-gray-500 text-xs">
                    {team.position}
                  </span>
                  <div className="flex items-center gap-2 min-w-0">
                    {team.crest ? (
                      <img
                        src={team.crest}
                        alt={team.short_name || team.team_name}
                        className="w-5 h-5 object-contain shrink-0"
                      />
                    ) : null}
                    <span className="font-semibold text-gray-800 truncate text-xs sm:text-sm">
                      {team.short_name || team.team_name}
                    </span>
                  </div>
                  <span className="text-right text-xs text-gray-500">
                    {team.played_games}
                  </span>
                  <span className="text-right text-xs text-gray-500">
                    {team.goal_difference > 0
                      ? `+${team.goal_difference}`
                      : team.goal_difference}
                  </span>
                  <span className="text-right font-extrabold text-gray-900 text-xs sm:text-sm">
                    {team.points}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {!hasStandings && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-800">
          <p className="font-bold">Ligatabellen har inte synkats ännu</p>
          <p className="text-xs text-amber-700 mt-0.5">
            Poängen räknas ut automatiskt så snart tabellen hämtats från
            Football-Data.org via synkjobbet.
          </p>
        </div>
      )}

      {/* Participants leaderboard */}
      {entries.length === 0 ? (
        <div className="bg-white p-10 rounded-3xl border border-gray-100 text-center shadow-sm">
          <p className="text-gray-500">
            Inga tippade sluttabeller hittades ännu.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => {
            const isExpanded = Boolean(expandedUsers[entry.userId]);
            const fallback = getFallbackAvatar(entry.name, entry.userId);
            const isFirst = entry.rank === 1 && entry.totalPoints > 0;
            const isSecond = entry.rank === 2 && entry.totalPoints > 0;
            const isThird = entry.rank === 3 && entry.totalPoints > 0;

            return (
              <div
                key={entry.userId}
                className={`rounded-2xl border overflow-hidden transition-all duration-200 ${
                  isFirst
                    ? "bg-gradient-to-r from-amber-50 to-yellow-50 border-amber-200 shadow-md"
                    : "bg-white border-gray-100 shadow-sm hover:shadow-md"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleUser(entry.userId)}
                  aria-expanded={isExpanded}
                  className="w-full text-left p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                    {/* Rank / medal */}
                    <div className="w-8 flex justify-center shrink-0">
                      {isFirst ? (
                        <span className="text-2xl sm:text-3xl drop-shadow-sm">
                          🥇
                        </span>
                      ) : isSecond ? (
                        <span className="text-2xl sm:text-3xl drop-shadow-sm">
                          🥈
                        </span>
                      ) : isThird ? (
                        <span className="text-2xl sm:text-3xl drop-shadow-sm">
                          🥉
                        </span>
                      ) : (
                        <span className="text-base sm:text-lg font-bold text-gray-400">
                          {entry.rank}
                        </span>
                      )}
                    </div>

                    {/* Avatar */}
                    {entry.avatarUrl ? (
                      <img
                        src={entry.avatarUrl}
                        alt={entry.name}
                        className="w-10 h-10 sm:w-12 sm:h-12 rounded-full shadow-sm object-cover shrink-0 border border-gray-100"
                      />
                    ) : (
                      <div
                        className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center text-white font-bold text-base sm:text-lg shadow-inner shrink-0 ${fallback.color}`}
                      >
                        {fallback.initial}
                      </div>
                    )}

                    {/* Name & hit breakdown */}
                    <div className="min-w-0">
                      <p
                        className={`font-bold text-sm sm:text-base truncate ${
                          isFirst ? "text-amber-900" : "text-gray-900"
                        }`}
                      >
                        {entry.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100/90 text-emerald-700 border border-emerald-200/80">
                          {entry.exactHits} exakt
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100/90 text-amber-700 border border-amber-200/80">
                          {entry.closeHits} nära (±1)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Total points + chevron */}
                  <div className="flex items-center gap-3 shrink-0">
                    <div
                      className={`flex flex-col items-end justify-center px-3.5 py-2 rounded-xl ${
                        isFirst ? "bg-amber-100/80" : "bg-gray-100/80"
                      }`}
                    >
                      <span
                        className={`font-black text-xl sm:text-2xl leading-none ${
                          isFirst ? "text-amber-700" : "text-gray-800"
                        }`}
                      >
                        {entry.totalPoints}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider mt-0.5 ${
                          isFirst ? "text-amber-700/80" : "text-gray-500"
                        }`}
                      >
                        poäng
                      </span>
                    </div>

                    <span className="text-xs text-gray-400 w-4 text-center">
                      {isExpanded ? "▲" : "▼"}
                    </span>
                  </div>
                </button>

                {/* Expandable predicted table (positions 1-20) */}
                {isExpanded && (
                  <div className="border-t border-gray-100 bg-gray-50/70 px-3 sm:px-5 py-4">
                    <div className="flex items-center justify-between mb-3 px-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Tippad sluttabell (1–20)
                      </span>
                      <span className="text-xs text-gray-500">
                        {entry.predictions.length} lag tippade
                      </span>
                    </div>

                    <ul className="space-y-1.5">
                      {entry.predictions.map((item) => {
                        const rowStyle =
                          item.pointsAwarded === 3
                            ? "bg-emerald-50/90 border-emerald-200"
                            : item.pointsAwarded === 1
                              ? "bg-amber-50/90 border-amber-200"
                              : "bg-white border-gray-100";

                        const posBadgeStyle =
                          item.pointsAwarded === 3
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : item.pointsAwarded === 1
                              ? "bg-amber-500 text-white border-amber-500"
                              : "bg-gray-50 text-gray-600 border-gray-200";

                        const pointsBadgeStyle =
                          item.pointsAwarded === 3
                            ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                            : item.pointsAwarded === 1
                              ? "bg-amber-100 text-amber-800 border-amber-200"
                              : "bg-gray-100 text-gray-500 border-gray-200";

                        return (
                          <li
                            key={item.teamId}
                            className={`flex items-center justify-between gap-2 p-2.5 sm:px-3 rounded-xl border shadow-2xs ${rowStyle}`}
                          >
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                              <span
                                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center font-bold text-xs sm:text-sm shrink-0 ${posBadgeStyle}`}
                              >
                                {item.predictedPosition}
                              </span>

                              {item.crest ? (
                                <img
                                  src={item.crest}
                                  alt={item.teamName}
                                  className="w-6 h-6 sm:w-7 sm:h-7 object-contain shrink-0"
                                />
                              ) : null}

                              <span className="font-semibold text-gray-800 text-xs sm:text-sm truncate">
                                {item.teamName}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] sm:text-xs font-semibold text-gray-600 bg-white/80 border border-gray-200/80 px-2 py-1 rounded-lg whitespace-nowrap">
                                Nu:{" "}
                                {item.actualPosition !== null
                                  ? `#${item.actualPosition}`
                                  : "–"}
                              </span>

                              <span
                                className={`w-11 text-center text-[11px] sm:text-xs font-extrabold py-1 rounded-lg border ${pointsBadgeStyle}`}
                              >
                                {item.pointsAwarded > 0
                                  ? `+${item.pointsAwarded}p`
                                  : "0p"}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
