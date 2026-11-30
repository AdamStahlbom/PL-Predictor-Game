-- Migration: Email reminders (reminder_logs) & admin flag (profiles.is_admin)
-- Run this in the Supabase SQL Editor.

-- 1. Add `is_admin` column to `public.profiles`
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

-- Prevent regular authenticated users from modifying `is_admin` on their own profile
-- (service_role and SQL Editor / postgres superuser bypass this check).
CREATE OR REPLACE FUNCTION public.prevent_is_admin_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
    IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Endast administratörer via servern kan ändra is_admin.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_is_admin_self_update ON public.profiles;
CREATE TRIGGER trg_prevent_is_admin_self_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_is_admin_self_update();

-- Example: Grant yourself admin access after running this migration:
-- UPDATE public.profiles SET is_admin = true WHERE id = '<DITT_USER_ID>';

-- 2. Create `public.reminder_logs` to prevent duplicate 24h reminders per gameweek & user
CREATE TABLE IF NOT EXISTS public.reminder_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  gameweek_id integer NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reminder_logs_gameweek_user_unique UNIQUE (gameweek_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_reminder_logs_gameweek_id
  ON public.reminder_logs (gameweek_id);

CREATE INDEX IF NOT EXISTS idx_reminder_logs_user_id
  ON public.reminder_logs (user_id);

-- Lock down `reminder_logs` so only service_role (backend/cron) can read/write it
ALTER TABLE public.reminder_logs ENABLE ROW LEVEL SECURITY;
