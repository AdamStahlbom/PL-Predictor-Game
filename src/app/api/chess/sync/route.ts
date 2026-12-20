import { NextResponse } from "next/server";
import { getChessAuthStatus } from "@/lib/admin-users";
import { createAdminClient } from "@/lib/supabase-admin";
import type { ChessColor, ChessResult } from "@/types/chess";

export const dynamic = "force-dynamic";

const DEFAULT_GITHUB_REPO = "adamstahlbom/pl-predictor-game";
const REPORT_WORKFLOW_FILE = "chess-report.yml";

interface ChessComPlayer {
  username: string;
  rating: number;
  result: string;
}

interface ChessComGame {
  url: string;
  pgn?: string;
  time_class: string;
  end_time: number;
  rules?: string;
  white: ChessComPlayer;
  black: ChessComPlayer;
}

const DRAW_RESULTS = new Set([
  "agreed",
  "repetition",
  "stalemate",
  "insufficient",
  "50move",
  "timevsinsufficient",
]);

function getTargetArchiveMonths(now: Date): { year: number; month: number }[] {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();

  const months: { year: number; month: number }[] = [{ year, month }];

  if (day <= 3) {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    months.unshift({ year: prevYear, month: prevMonth });
  }

  return months;
}

async function fetchMonthlyArchive(
  username: string,
  year: number,
  month: number,
  userAgent: string,
): Promise<ChessComGame[]> {
  const mm = String(month).padStart(2, "0");
  const url = `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/${year}/${mm}`;

  const response = await fetch(url, {
    headers: {
      "User-Agent": userAgent,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (response.status === 404) {
    return [];
  }

  if (!response.ok) {
    throw new Error(`Chess.com API fel (${response.status}) för ${url}`);
  }

  const data = (await response.json()) as { games?: ChessComGame[] };
  return data.games ?? [];
}

function resolveResult(playerResult: string): ChessResult {
  if (playerResult === "win") return "win";
  if (DRAW_RESULTS.has(playerResult)) return "draw";
  return "loss";
}

function extractOpeningName(pgn: string): string | null {
  const ecoUrlMatch = pgn.match(/^\[ECOUrl\s+"([^"]+)"\]/m);
  if (ecoUrlMatch?.[1]) {
    const slug = ecoUrlMatch[1].split("/").filter(Boolean).pop();
    if (slug) {
      return slug
        .replace(/-\d+\..*$/, "")
        .replace(/-/g, " ")
        .trim();
    }
  }

  const openingMatch = pgn.match(/^\[Opening\s+"([^"]+)"\]/m);
  if (openingMatch?.[1]) return openingMatch[1].trim();

  const ecoMatch = pgn.match(/^\[ECO\s+"([^"]+)"\]/m);
  if (ecoMatch?.[1]) return ecoMatch[1].trim();

  return null;
}

async function handleReportDispatch() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";

  if (!token) {
    return NextResponse.json(
      {
        error:
          "GITHUB_TOKEN saknas på servern. Lägg till en GitHub Personal Access Token (Actions: Read and write) för att trigga Gemini-rapporten.",
      },
      { status: 500 },
    );
  }

  const dispatchUrl = `https://api.github.com/repos/${repo}/actions/workflows/${REPORT_WORKFLOW_FILE}/dispatches`;
  const response = await fetch(dispatchUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: branch }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(
      `GitHub workflow dispatch failed for ${REPORT_WORKFLOW_FILE} (${response.status}):`,
      errorText,
    );
    return NextResponse.json(
      {
        error: `Kunde inte starta ${REPORT_WORKFLOW_FILE} i GitHub Actions (HTTP ${response.status}).`,
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    success: true,
    workflow: REPORT_WORKFLOW_FILE,
    message:
      "Generering av ny Gemini-rapport har startats i GitHub Actions! Den dyker upp inom kort.",
    actionsUrl: `https://github.com/${repo}/actions/workflows/${REPORT_WORKFLOW_FILE}`,
  });
}

async function handleFastPgnSync() {
  const username = process.env.CHESS_COM_USERNAME?.trim();
  const contact = process.env.CHESS_COM_CONTACT || "adamstahlbom.se";

  if (!username) {
    return NextResponse.json(
      {
        error:
          "CHESS_COM_USERNAME saknas på servern. Lägg till miljövariabeln i .env.local och Vercel.",
      },
      { status: 500 },
    );
  }

  const userAgent = `chess-coach/1.0 (username: ${username}; contact: ${contact})`;
  const supabaseAdmin = createAdminClient();

  const months = getTargetArchiveMonths(new Date());
  const fetchedGames: ChessComGame[] = [];

  for (const { year, month } of months) {
    const games = await fetchMonthlyArchive(username, year, month, userAgent);
    fetchedGames.push(...games);
  }

  const standardGames = fetchedGames.filter(
    (g) => Boolean(g.url && g.pgn) && (!g.rules || g.rules === "chess"),
  );

  if (standardGames.length === 0) {
    return NextResponse.json({
      success: true,
      syncedCount: 0,
      message: "Inga nya standardpartier hittades i Chess.com-arkivet.",
    });
  }

  const urls = standardGames.map((g) => g.url);
  const { data: existingRows, error: existingError } = await supabaseAdmin
    .from("chess_games")
    .select("chess_com_url")
    .in("chess_com_url", urls);

  if (existingError) {
    throw new Error(
      `Kunde inte kontrollera befintliga partier: ${existingError.message}`,
    );
  }

  const existingUrlSet = new Set(
    (existingRows ?? []).map((r: { chess_com_url: string }) => r.chess_com_url),
  );

  const newGames = standardGames
    .filter((g) => !existingUrlSet.has(g.url))
    .sort((a, b) => a.end_time - b.end_time);

  if (newGames.length === 0) {
    return NextResponse.json({
      success: true,
      syncedCount: 0,
      message: "Alla partier från Chess.com är redan synkade!",
    });
  }

  const rowsToInsert = newGames.map((game) => {
    const isWhite =
      game.white.username.toLowerCase() === username.toLowerCase();
    const playerColor: ChessColor = isWhite ? "white" : "black";
    const playerInfo = isWhite ? game.white : game.black;
    const opponentInfo = isWhite ? game.black : game.white;

    return {
      chess_com_url: game.url,
      pgn: game.pgn!,
      time_class: game.time_class || "rapid",
      result: resolveResult(playerInfo.result),
      player_color: playerColor,
      player_rating: playerInfo.rating ?? null,
      opponent_username: opponentInfo.username ?? null,
      opponent_rating: opponentInfo.rating ?? null,
      opening_name: extractOpeningName(game.pgn!),
      accuracy_estimate: null,
      eval_history_cp: null,
      played_at: new Date(game.end_time * 1000).toISOString(),
      stockfish_analyzed: false,
    };
  });

  const { error: insertError } = await supabaseAdmin
    .from("chess_games")
    .insert(rowsToInsert);

  if (insertError) {
    throw new Error(`Kunde inte spara nya partier: ${insertError.message}`);
  }

  return NextResponse.json({
    success: true,
    syncedCount: rowsToInsert.length,
    message: `Synkade ${rowsToInsert.length} ${rowsToInsert.length === 1 ? "nytt parti" : "nya partier"} från Chess.com! Öppna ett parti för automatisk Stockfish-analys i webbläsaren.`,
  });
}

export async function POST(request: Request) {
  const { isAdmin, hasChessAccess, user } = await getChessAuthStatus();

  if (!user) {
    return NextResponse.json(
      { error: "Du måste vara inloggad." },
      { status: 401 },
    );
  }

  if (!hasChessAccess) {
    return NextResponse.json(
      { error: "Åtkomst nekad. Du behöver schack-rollen för att synka." },
      { status: 403 },
    );
  }

  let target: "sync" | "report" = "sync";
  try {
    const text = await request.text();
    if (text) {
      const parsed = JSON.parse(text) as { workflow?: unknown };
      if (parsed.workflow === "report") {
        target = "report";
      }
    }
  } catch {
    // Default to "sync"
  }

  try {
    if (target === "report") {
      if (!isAdmin) {
        return NextResponse.json(
          {
            error:
              "Åtkomst nekad. Endast administratörer kan trigga en ny Gemini-rapport.",
          },
          { status: 403 },
        );
      }
      return await handleReportDispatch();
    }

    return await handleFastPgnSync();
  } catch (error: unknown) {
    console.error("Chess sync route failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Internt fel vid synkning av schackpartier.",
      },
      { status: 500 },
    );
  }
}
