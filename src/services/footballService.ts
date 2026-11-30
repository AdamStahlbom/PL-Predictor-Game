// src/services/footballService.ts
import { createClient } from "@supabase/supabase-js";
import { findLocalTeamForApiTeam } from "@/lib/teams";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

interface FootballDataMatch {
  id: number;
  matchday: number;
  utcDate: string;
  status: string;
  homeTeam: { name: string; crest?: string };
  awayTeam: { name: string; crest?: string };
  score: { fullTime: { home: number | null; away: number | null } };
}

interface FootballDataStandingRow {
  position: number;
  team: {
    id: number;
    name: string;
    shortName?: string;
    crest?: string;
  };
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalDifference: number;
}

interface FootballDataStandingGroup {
  type: string;
  table: FootballDataStandingRow[];
}

export async function syncPremierLeagueMatches() {
  const response = await fetch(
    "https://api.football-data.org/v4/competitions/PL/matches",
    {
      method: "GET",
      headers: {
        "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY!,
      },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `Football-Data.org matches svarade med status ${response.status}`,
    );
  }

  const data = await response.json();

  if (!data.matches || data.matches.length === 0) {
    throw new Error("Inga matcher hittades från Football-Data.org");
  }

  const matchesToInsert = (data.matches as FootballDataMatch[]).map((match) => ({
    id: match.id,
    gameweek_id: match.matchday,
    home_team: match.homeTeam.name,
    away_team: match.awayTeam.name,
    home_logo: match.homeTeam.crest || "",
    away_logo: match.awayTeam.crest || "",
    kick_off: match.utcDate,
    home_score: match.score.fullTime.home,
    away_score: match.score.fullTime.away,
    status: match.status,
  }));

  const { error } = await supabaseAdmin
    .from("matches")
    .upsert(matchesToInsert, { onConflict: "id" });

  if (error) throw error;

  return matchesToInsert.length;
}

export async function syncPremierLeagueStandings() {
  const response = await fetch(
    "https://api.football-data.org/v4/competitions/PL/standings",
    {
      method: "GET",
      headers: {
        "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY!,
      },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `Football-Data.org standings svarade med status ${response.status}`,
    );
  }

  const data = await response.json();
  const standingsGroups = (data.standings ?? []) as FootballDataStandingGroup[];
  const totalStanding =
    standingsGroups.find((group) => group.type === "TOTAL") ??
    standingsGroups[0];

  if (!totalStanding?.table || totalStanding.table.length === 0) {
    throw new Error("Ingen ligatabell hittades från Football-Data.org");
  }

  const updatedAt = new Date().toISOString();

  const standingsToUpsert = totalStanding.table.map((row) => {
    const localTeam = findLocalTeamForApiTeam({
      name: row.team.name,
      shortName: row.team.shortName,
    });

    return {
      team_id: row.team.id,
      local_team_id: localTeam?.id ?? null,
      team_name: row.team.name,
      short_name: row.team.shortName || row.team.name,
      crest: row.team.crest || localTeam?.logo_url || "",
      position: row.position,
      played_games: row.playedGames ?? 0,
      won: row.won ?? 0,
      draw: row.draw ?? 0,
      lost: row.lost ?? 0,
      points: row.points ?? 0,
      goal_difference: row.goalDifference ?? 0,
      updated_at: updatedAt,
    };
  });

  const syncedTeamIds = standingsToUpsert.map((row) => row.team_id);
  if (syncedTeamIds.length > 0) {
    const { error: cleanupError } = await supabaseAdmin
      .from("standings")
      .delete()
      .not("team_id", "in", `(${syncedTeamIds.join(",")})`);

    if (cleanupError) {
      console.error("Kunde inte rensa gamla rader i standings:", cleanupError);
    }
  }

  const { error } = await supabaseAdmin
    .from("standings")
    .upsert(standingsToUpsert, { onConflict: "team_id" });

  if (error) throw error;

  return standingsToUpsert.length;
}
