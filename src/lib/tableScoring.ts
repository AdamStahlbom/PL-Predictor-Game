import { PREMIER_LEAGUE_TEAMS, findLocalTeamForApiTeam } from "./teams";
import type {
  ScoredTeamPrediction,
  SeasonPredictionRow,
  StandingRow,
  TableLeaderboardEntry,
} from "@/types";

export function scorePositionDifference(
  predictedPosition: number,
  actualPosition: number | null,
): 0 | 1 | 3 {
  if (actualPosition === null) return 0;
  const distance = Math.abs(predictedPosition - actualPosition);
  if (distance === 0) return 3;
  if (distance === 1) return 1;
  return 0;
}

export function buildTableLeaderboard(
  standings: StandingRow[],
  rawPredictions: SeasonPredictionRow[],
): TableLeaderboardEntry[] {
  const standingByLocalTeamId = new Map<number, StandingRow>();

  for (const row of standings) {
    const resolvedLocalId =
      row.local_team_id ??
      findLocalTeamForApiTeam({
        name: row.team_name,
        shortName: row.short_name,
      })?.id ??
      null;

    if (resolvedLocalId !== null) {
      standingByLocalTeamId.set(resolvedLocalId, row);
    }
  }

  const teamById = new Map(PREMIER_LEAGUE_TEAMS.map((t) => [t.id, t]));

  const userMap = new Map<
    string,
    {
      userId: string;
      name: string;
      avatarUrl: string | null;
      predictions: ScoredTeamPrediction[];
      totalPoints: number;
      exactHits: number;
      closeHits: number;
    }
  >();

  for (const pred of rawPredictions) {
    const profile = Array.isArray(pred.profiles)
      ? pred.profiles[0]
      : pred.profiles;

    if (!userMap.has(pred.user_id)) {
      userMap.set(pred.user_id, {
        userId: pred.user_id,
        name:
          profile?.display_name ||
          profile?.full_name ||
          `Spelare ${pred.user_id.substring(0, 4)}`,
        avatarUrl: profile?.avatar_url || null,
        predictions: [],
        totalPoints: 0,
        exactHits: 0,
        closeHits: 0,
      });
    }

    const entry = userMap.get(pred.user_id)!;
    const localTeam = teamById.get(pred.team_id);
    const standing = standingByLocalTeamId.get(pred.team_id) ?? null;

    const actualPosition = standing ? standing.position : null;
    const pointsAwarded = scorePositionDifference(
      pred.position,
      actualPosition,
    );

    entry.totalPoints += pointsAwarded;
    if (pointsAwarded === 3) entry.exactHits += 1;
    if (pointsAwarded === 1) entry.closeHits += 1;

    entry.predictions.push({
      teamId: pred.team_id,
      teamName:
        localTeam?.name || standing?.short_name || standing?.team_name || `Lag #${pred.team_id}`,
      crest: localTeam?.logo_url || standing?.crest || "",
      predictedPosition: pred.position,
      actualPosition,
      actualPoints: standing ? standing.points : null,
      playedGames: standing ? standing.played_games : null,
      pointsAwarded,
    });
  }

  const sorted = Array.from(userMap.values())
    .filter((entry) => entry.predictions.length > 0)
    .map((entry) => {
      entry.predictions.sort(
        (a, b) => a.predictedPosition - b.predictedPosition,
      );
      return entry;
    })
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) {
        return b.totalPoints - a.totalPoints;
      }
      if (b.exactHits !== a.exactHits) {
        return b.exactHits - a.exactHits;
      }
      if (b.closeHits !== a.closeHits) {
        return b.closeHits - a.closeHits;
      }
      return a.name.localeCompare(b.name, "sv-SE");
    });

  return sorted.map((entry, index) => {
    let rank = index + 1;
    if (index > 0) {
      const prev = sorted[index - 1];
      if (
        prev.totalPoints === entry.totalPoints &&
        prev.exactHits === entry.exactHits
      ) {
        // Find the first index with the same score & tie-breaker
        const firstSameIdx = sorted.findIndex(
          (item) =>
            item.totalPoints === entry.totalPoints &&
            item.exactHits === entry.exactHits,
        );
        rank = firstSameIdx + 1;
      }
    }

    return {
      ...entry,
      rank,
    };
  });
}
