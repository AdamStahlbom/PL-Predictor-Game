export type ChessTimeClass = "rapid" | "blitz" | "bullet" | "daily" | string;
export type ChessResult = "win" | "loss" | "draw";
export type ChessColor = "white" | "black";
export type BlunderSeverity = "inaccuracy" | "mistake" | "blunder";
export type ChessPhase = "opening" | "middlegame" | "endgame";

export interface ChessGame {
  id: string;
  chess_com_url: string;
  pgn: string;
  time_class: ChessTimeClass;
  result: ChessResult;
  player_color: ChessColor;
  player_rating: number | null;
  opponent_username: string | null;
  opponent_rating: number | null;
  opening_name: string | null;
  accuracy_estimate: number | null;
  eval_history_cp?: number[] | null;
  played_at: string;
  stockfish_analyzed: boolean;
  created_at: string;
}

export interface ChessBlunder {
  id: string;
  game_id: string;
  move_number: number;
  fen_before: string;
  played_move_san: string;
  best_move_uci: string;
  best_move_san: string | null;
  eval_before_cp: number;
  eval_after_cp: number;
  eval_swing_cp: number;
  severity: BlunderSeverity;
  phase: ChessPhase | null;
  created_at: string;
}

export interface ChessGameWithBlunders extends ChessGame {
  chess_blunders: ChessBlunder[];
}

export interface RecurringMistake {
  theme: string;
  count: number;
  description: string;
  example_move: string;
}

export interface OpeningNote {
  opening: string;
  color: ChessColor;
  record: string;
  advice: string;
}

export interface FocusArea {
  title: string;
  drill_suggestion: string;
  priority: "high" | "medium" | "low";
}

export interface ChessCoachReport {
  id: string;
  period_start: string;
  period_end: string;
  games_analyzed: number;
  summary: string;
  recurring_mistakes: RecurringMistake[];
  opening_notes: OpeningNote[];
  focus_areas: FocusArea[];
  created_at: string;
}
