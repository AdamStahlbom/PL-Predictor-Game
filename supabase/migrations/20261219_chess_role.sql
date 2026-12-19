-- Migration: Add `has_chess_access` role flag on `public.profiles`
-- Run this in the Supabase SQL Editor.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS has_chess_access boolean NOT NULL DEFAULT false;

-- Protect both `is_admin` and `has_chess_access` so regular users cannot grant themselves roles
CREATE OR REPLACE FUNCTION public.prevent_is_admin_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF (NEW.is_admin IS DISTINCT FROM OLD.is_admin)
     OR (NEW.has_chess_access IS DISTINCT FROM OLD.has_chess_access) THEN
    IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Endast administratörer via servern kan ändra roller (is_admin / has_chess_access).';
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

-- Example: Grant a user the chess role:
-- UPDATE public.profiles SET has_chess_access = true WHERE id = '<USER_ID>';
