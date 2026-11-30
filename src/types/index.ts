// src/types/index.ts
export interface Match {
  id: number;
  home_team: string;
  away_team: string;
  home_logo: string;
  away_logo: string;
  kick_off: string;
  status: string;
  gameweek_id: number;
  home_score: number | null;
  away_score: number | null;
}
export interface Prediction {
  id?: number;
  user_id: string;
  match_id: number;
  outcome: "1" | "X" | "2";
}

export interface StandingRow {
  team_id: number;
  local_team_id: number | null;
  team_name: string;
  short_name: string | null;
  crest: string | null;
  position: number;
  played_games: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goal_difference: number;
  updated_at: string;
}

export interface SeasonPredictionRow {
  user_id: string;
  team_id: number;
  position: number;
  profiles?:
    | {
        full_name: string | null;
        display_name: string | null;
        avatar_url: string | null;
      }
    | {
        full_name: string | null;
        display_name: string | null;
        avatar_url: string | null;
      }[]
    | null;
}

export interface ScoredTeamPrediction {
  teamId: number;
  teamName: string;
  crest: string;
  predictedPosition: number;
  actualPosition: number | null;
  actualPoints: number | null;
  playedGames: number | null;
  pointsAwarded: 0 | 1 | 3;
}

export interface TableLeaderboardEntry {
  userId: string;
  name: string;
  avatarUrl: string | null;
  rank: number;
  totalPoints: number;
  exactHits: number;
  closeHits: number;
  predictions: ScoredTeamPrediction[];
}
