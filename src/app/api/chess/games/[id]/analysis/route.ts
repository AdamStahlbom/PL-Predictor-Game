import { NextResponse } from "next/server";
import { getChessAuthStatus } from "@/lib/admin-users";
import { createAdminClient } from "@/lib/supabase-admin";
import type { BlunderSeverity, ChessPhase } from "@/types/chess";

export const dynamic = "force-dynamic";

interface IncomingBlunder {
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
}

interface SaveAnalysisBody {
  accuracy_estimate?: unknown;
  eval_history_cp?: unknown;
  blunders?: unknown;
}

const VALID_SEVERITIES = new Set<BlunderSeverity>([
  "inaccuracy",
  "mistake",
  "blunder",
]);
const VALID_PHASES = new Set<ChessPhase>(["opening", "middlegame", "endgame"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { hasChessAccess, user } = await getChessAuthStatus();

  if (!user) {
    return NextResponse.json(
      { error: "Du måste vara inloggad." },
      { status: 401 },
    );
  }

  if (!hasChessAccess) {
    return NextResponse.json(
      { error: "Åtkomst nekad. Du saknar schack-rollen." },
      { status: 403 },
    );
  }

  const { id: gameId } = await context.params;
  if (!gameId || gameId.length < 10) {
    return NextResponse.json({ error: "Ogiltigt game_id." }, { status: 400 });
  }

  let body: SaveAnalysisBody;
  try {
    body = (await request.json()) as SaveAnalysisBody;
  } catch {
    return NextResponse.json(
      { error: "Ogiltigt JSON-format." },
      { status: 400 },
    );
  }

  const accuracyEstimate =
    typeof body.accuracy_estimate === "number" &&
    Number.isFinite(body.accuracy_estimate)
      ? Math.max(0, Math.min(100, Number(body.accuracy_estimate.toFixed(2))))
      : null;

  const evalHistoryCp = Array.isArray(body.eval_history_cp)
    ? body.eval_history_cp
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
        .map((v) => Math.max(-10000, Math.min(10000, Math.round(v))))
    : null;

  if (!evalHistoryCp || evalHistoryCp.length < 2) {
    return NextResponse.json(
      { error: "eval_history_cp måste innehålla minst 2 värden." },
      { status: 400 },
    );
  }

  const rawBlunders = Array.isArray(body.blunders) ? body.blunders : [];
  const sanitizedBlunders: IncomingBlunder[] = [];

  for (const item of rawBlunders) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    const severity = b.severity as BlunderSeverity;
    const phase = b.phase as ChessPhase | null;

    if (
      typeof b.move_number !== "number" ||
      typeof b.fen_before !== "string" ||
      typeof b.played_move_san !== "string" ||
      typeof b.best_move_uci !== "string" ||
      typeof b.eval_before_cp !== "number" ||
      typeof b.eval_after_cp !== "number" ||
      typeof b.eval_swing_cp !== "number" ||
      !VALID_SEVERITIES.has(severity)
    ) {
      continue;
    }

    sanitizedBlunders.push({
      move_number: Math.round(b.move_number),
      fen_before: b.fen_before,
      played_move_san: b.played_move_san,
      best_move_uci: b.best_move_uci,
      best_move_san:
        typeof b.best_move_san === "string" ? b.best_move_san : null,
      eval_before_cp: Math.round(b.eval_before_cp),
      eval_after_cp: Math.round(b.eval_after_cp),
      eval_swing_cp: Math.round(b.eval_swing_cp),
      severity,
      phase: phase && VALID_PHASES.has(phase) ? phase : null,
    });
  }

  const supabaseAdmin = createAdminClient();

  try {
    // Replace any existing blunders for this game (idempotent caching, NO cap!)
    const { error: deleteError } = await supabaseAdmin
      .from("chess_blunders")
      .delete()
      .eq("game_id", gameId);

    if (deleteError) {
      throw new Error(
        `Kunde inte rensa tidigare blunders: ${deleteError.message}`,
      );
    }

    let insertedBlunders: unknown[] = [];
    if (sanitizedBlunders.length > 0) {
      const { data: blunderData, error: insertError } = await supabaseAdmin
        .from("chess_blunders")
        .insert(
          sanitizedBlunders.map((b) => ({
            game_id: gameId,
            ...b,
          })),
        )
        .select("*");

      if (insertError) {
        throw new Error(
          `Kunde inte spara blunders: ${insertError.message}`,
        );
      }
      insertedBlunders = blunderData ?? [];
    }

    const { error: updateError } = await supabaseAdmin
      .from("chess_games")
      .update({
        stockfish_analyzed: true,
        accuracy_estimate: accuracyEstimate,
        eval_history_cp: evalHistoryCp,
      })
      .eq("id", gameId);

    if (updateError) {
      throw new Error(
        `Kunde inte uppdatera partiets analysstatus: ${updateError.message}`,
      );
    }

    return NextResponse.json({
      success: true,
      gameId,
      accuracy_estimate: accuracyEstimate,
      eval_history_cp: evalHistoryCp,
      blunders: insertedBlunders,
    });
  } catch (error: unknown) {
    console.error(`Failed to save analysis for game ${gameId}:`, error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Internt fel vid sparning av analys.",
      },
      { status: 500 },
    );
  }
}
