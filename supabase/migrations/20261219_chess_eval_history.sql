-- Migration: Add per-half-move Stockfish evaluation history to chess_games
-- Values are centipawns from White's perspective (positive = White advantage, negative = Black advantage).
-- Index 0 = starting position, index i + 1 = position after half-move i.

ALTER TABLE public.chess_games
  ADD COLUMN IF NOT EXISTS eval_history_cp jsonb;
