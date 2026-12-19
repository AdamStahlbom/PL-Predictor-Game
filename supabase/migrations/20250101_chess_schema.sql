-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- Table 1: chess_games
create table if not exists public.chess_games (
    id uuid primary key default gen_random_uuid(),
    chess_com_url text unique not null,
    pgn text not null,
    time_class text not null, -- rapid, blitz, bullet, daily
    result text not null,     -- win, loss, draw
    player_color text not null check (player_color in ('white', 'black')),
    player_rating integer,
    opponent_username text,
    opponent_rating integer,
    opening_name text,
    accuracy_estimate numeric(5,2),
    played_at timestamptz not null,
    stockfish_analyzed boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists idx_chess_games_played_at on public.chess_games (played_at desc);
create index if not exists idx_chess_games_analyzed on public.chess_games (stockfish_analyzed);

-- Table 2: chess_blunders
create table if not exists public.chess_blunders (
    id uuid primary key default gen_random_uuid(),
    game_id uuid not null references public.chess_games(id) on delete cascade,
    move_number integer not null,
    fen_before text not null,
    played_move_san text not null,
    best_move_uci text not null,
    best_move_san text,
    eval_before_cp integer not null,
    eval_after_cp integer not null,
    eval_swing_cp integer not null,
    severity text not null check (severity in ('inaccuracy', 'mistake', 'blunder')),
    phase text check (phase in ('opening', 'middlegame', 'endgame')),
    created_at timestamptz not null default now()
);

create index if not exists idx_chess_blunders_game_id on public.chess_blunders (game_id);
create index if not exists idx_chess_blunders_severity on public.chess_blunders (severity);

-- Table 3: chess_coach_reports
create table if not exists public.chess_coach_reports (
    id uuid primary key default gen_random_uuid(),
    period_start date not null,
    period_end date not null,
    games_analyzed integer not null,
    summary text not null,
    recurring_mistakes jsonb not null default '[]'::jsonb,
    opening_notes jsonb not null default '[]'::jsonb,
    focus_areas jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists idx_chess_coach_reports_created on public.chess_coach_reports (created_at desc);

-- Row Level Security (RLS) Configuration
alter table public.chess_games enable row level security;
alter table public.chess_blunders enable row level security;
alter table public.chess_coach_reports enable row level security;

-- Public read access for frontend presentation
drop policy if exists "Allow public read access on chess_games" on public.chess_games;
create policy "Allow public read access on chess_games"
    on public.chess_games for select using (true);

drop policy if exists "Allow public read access on chess_blunders" on public.chess_blunders;
create policy "Allow public read access on chess_blunders"
    on public.chess_blunders for select using (true);

drop policy if exists "Allow public read access on chess_coach_reports" on public.chess_coach_reports;
create policy "Allow public read access on chess_coach_reports"
    on public.chess_coach_reports for select using (true);

-- Mutations are restricted to Service Role Key (used in GitHub Actions scripts)
