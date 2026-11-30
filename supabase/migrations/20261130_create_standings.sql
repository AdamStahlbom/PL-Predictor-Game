-- Migration: Create standings table & ensure constraints/RLS for sluttabell-tippning
-- Run this in the Supabase SQL Editor (or via `supabase db push`).

-- 1. Create `standings` table for the live Premier League table from Football-Data.org
CREATE TABLE IF NOT EXISTS public.standings (
  team_id integer PRIMARY KEY,                          -- Football-Data.org team.id
  local_team_id integer UNIQUE,                         -- Maps to PREMIER_LEAGUE_TEAMS id (1-20) in src/lib/teams.ts
  team_name text NOT NULL,                              -- Full name from Football-Data.org (e.g. "Arsenal FC")
  short_name text,                                      -- Short name from Football-Data.org (e.g. "Arsenal")
  crest text,                                           -- Club crest URL from Football-Data.org
  position integer NOT NULL CHECK (position >= 1 AND position <= 20),
  played_games integer NOT NULL DEFAULT 0,
  won integer NOT NULL DEFAULT 0,
  draw integer NOT NULL DEFAULT 0,
  lost integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  goal_difference integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_standings_position ON public.standings (position);
CREATE INDEX IF NOT EXISTS idx_standings_local_team_id ON public.standings (local_team_id);

-- 2. Enable RLS on `standings`
-- Everyone (including logged-out visitors) can read standings.
-- Only service_role (which bypasses RLS) can insert/update/delete standings.
ALTER TABLE public.standings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access to standings" ON public.standings;
CREATE POLICY "Allow public read access to standings"
  ON public.standings
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 3. Ensure constraints & public read RLS on existing `season_predictions` table
-- Note: `UNIQUE (user_id, position)` is DEFERRABLE INITIALLY DEFERRED so bulk upserts
-- that swap two teams' positions in a single statement succeed cleanly at commit time.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.season_predictions'::regclass
      AND conname = 'season_predictions_position_check'
  ) THEN
    ALTER TABLE public.season_predictions
      ADD CONSTRAINT season_predictions_position_check
      CHECK (position >= 1 AND position <= 20);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.season_predictions'::regclass
      AND conname = 'season_predictions_user_team_unique'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.season_predictions'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(user_id, team_id)%'
  ) THEN
    ALTER TABLE public.season_predictions
      ADD CONSTRAINT season_predictions_user_team_unique
      UNIQUE (user_id, team_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.season_predictions'::regclass
      AND conname = 'season_predictions_user_position_unique'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.season_predictions'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(user_id, position)%'
  ) THEN
    ALTER TABLE public.season_predictions
      ADD CONSTRAINT season_predictions_user_position_unique
      UNIQUE (user_id, position)
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END
$$;

-- Allow both logged-out visitors and signed-in users to read season_predictions on /sluttabell
ALTER TABLE public.season_predictions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access to season_predictions" ON public.season_predictions;
CREATE POLICY "Allow public read access to season_predictions"
  ON public.season_predictions
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Ensure public read access to profiles (display_name, full_name, avatar_url) for /sluttabell
-- If you already have a SELECT policy on `profiles` for `public`/`anon`, this will keep it working.
DROP POLICY IF EXISTS "Allow public read access to profiles" ON public.profiles;
CREATE POLICY "Allow public read access to profiles"
  ON public.profiles
  FOR SELECT
  TO anon, authenticated
  USING (true);
