import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI, Type } from "@google/genai";
import type {
  ChessGameWithBlunders,
  FocusArea,
  OpeningNote,
  RecurringMistake,
} from "../src/types/chess";

interface GeneratedReportPayload {
  summary: string;
  recurring_mistakes: RecurringMistake[];
  opening_notes: OpeningNote[];
  focus_areas: FocusArea[];
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function main() {
  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const geminiApiKey = process.env.GEMINI_API_KEY;

  if (!supabaseUrl || !serviceRoleKey || !geminiApiKey) {
    throw new Error(
      "Saknar obligatoriska miljövariabler: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY och GEMINI_API_KEY.",
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const { data: gamesData, error: gamesError } = await supabase
    .from("chess_games")
    .select(
      `
      id,
      chess_com_url,
      time_class,
      result,
      player_color,
      player_rating,
      opponent_username,
      opponent_rating,
      opening_name,
      accuracy_estimate,
      played_at,
      stockfish_analyzed,
      created_at,
      chess_blunders (
        id,
        game_id,
        move_number,
        fen_before,
        played_move_san,
        best_move_uci,
        best_move_san,
        eval_before_cp,
        eval_after_cp,
        eval_swing_cp,
        severity,
        phase,
        created_at
      )
    `,
    )
    .gte("played_at", sevenDaysAgo.toISOString())
    .eq("stockfish_analyzed", true)
    .order("played_at", { ascending: false });

  if (gamesError) {
    throw new Error(`Kunde inte hämta schackpartier: ${gamesError.message}`);
  }

  const games = (gamesData ?? []) as unknown as ChessGameWithBlunders[];

  if (games.length === 0) {
    console.log(
      "Inga analyserade partier från de senaste 7 dagarna hittades. Avbryter rapportgenerering.",
    );
    return;
  }

  // Aggregate deterministic statistics
  let wins = 0;
  let losses = 0;
  let draws = 0;

  const phaseCounts: Record<string, number> = {
    opening: 0,
    middlegame: 0,
    endgame: 0,
  };
  const severityCounts: Record<string, number> = {
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };

  const openingStats = new Map<
    string,
    {
      opening: string;
      color: "white" | "black";
      wins: number;
      losses: number;
      draws: number;
      mistakes: number;
    }
  >();

  // Deterministic Stockfish data ONLY (never send raw PGN to Gemini)
  const stockfishEvents: {
    played_at: string;
    player_color: string;
    opening: string;
    move_number: number;
    fen_before: string;
    played_move_san: string;
    best_move_san: string | null;
    best_move_uci: string;
    eval_before_cp: number;
    eval_after_cp: number;
    eval_swing_cp: number;
    severity: string;
    phase: string | null;
  }[] = [];

  for (const game of games) {
    if (game.result === "win") wins += 1;
    else if (game.result === "loss") losses += 1;
    else draws += 1;

    const openingLabel = game.opening_name || "Okänd öppning";
    const key = `${openingLabel}__${game.player_color}`;
    const existing = openingStats.get(key) ?? {
      opening: openingLabel,
      color: game.player_color,
      wins: 0,
      losses: 0,
      draws: 0,
      mistakes: 0,
    };

    if (game.result === "win") existing.wins += 1;
    else if (game.result === "loss") existing.losses += 1;
    else existing.draws += 1;

    const blunders = game.chess_blunders ?? [];
    existing.mistakes += blunders.length;
    openingStats.set(key, existing);

    for (const b of blunders) {
      if (b.phase && phaseCounts[b.phase] !== undefined) {
        phaseCounts[b.phase] += 1;
      }
      if (severityCounts[b.severity] !== undefined) {
        severityCounts[b.severity] += 1;
      }

      stockfishEvents.push({
        played_at: game.played_at,
        player_color: game.player_color,
        opening: openingLabel,
        move_number: b.move_number,
        fen_before: b.fen_before,
        played_move_san: b.played_move_san,
        best_move_san: b.best_move_san,
        best_move_uci: b.best_move_uci,
        eval_before_cp: b.eval_before_cp,
        eval_after_cp: b.eval_after_cp,
        eval_swing_cp: b.eval_swing_cp,
        severity: b.severity,
        phase: b.phase,
      });
    }
  }

  // Compact representation when there are many mistake events across all games
  const isCompactMode = stockfishEvents.length > 60;
  const serializedEvents = stockfishEvents
    .sort((a, b) => b.eval_swing_cp - a.eval_swing_cp)
    .map((ev) =>
      isCompactMode
        ? {
            color: ev.player_color,
            opening: ev.opening,
            move: ev.move_number,
            played: ev.played_move_san,
            best: ev.best_move_san || ev.best_move_uci,
            swing_cp: ev.eval_swing_cp,
            severity: ev.severity,
            phase: ev.phase,
          }
        : ev,
    );

  const promptData = {
    period: {
      start: toIsoDate(sevenDaysAgo),
      end: toIsoDate(now),
    },
    overall: {
      games_analyzed: games.length,
      wins,
      losses,
      draws,
      win_rate_percent: Math.round((wins / games.length) * 100),
      total_mistakes_detected: stockfishEvents.length,
    },
    mistakes_by_phase: phaseCounts,
    mistakes_by_severity: severityCounts,
    openings: Array.from(openingStats.values()),
    stockfish_detected_mistakes: serializedEvents,
  };

  const ai = new GoogleGenAI({ apiKey: geminiApiKey });

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash",
    contents: `Här är veckans deterministiska Stockfish-data och partistatistik i JSON-format:\n\n${JSON.stringify(promptData, null, 2)}`,
    config: {
      systemInstruction:
        "Du är en erfaren, pedagogisk och uppmuntrande schacktränare som skriver på ren, naturlig svenska. " +
        "Din analys ska vila 100% på den empiriska Stockfish-data och statistik som bifogas. " +
        "Hitta aldrig på egna drag, varianter eller utvärderingar som inte stöds av underlaget. " +
        "Referera till faktiska drag (t.ex. spelat drag kontra Stockfishs bästa drag) och ge konkreta, genomförbara träningsråd. " +
        "Returnera max 3 prioriterade fokusområden i focus_areas.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description:
              "En övergripande, pedagogisk analys av veckans spel på ren svenska.",
          },
          recurring_mistakes: {
            type: Type.ARRAY,
            description:
              "Återkommande misstagsmönster baserade på Stockfish-dragen.",
            items: {
              type: Type.OBJECT,
              properties: {
                theme: { type: Type.STRING },
                count: { type: Type.INTEGER },
                description: { type: Type.STRING },
                example_move: { type: Type.STRING },
              },
              required: ["theme", "count", "description", "example_move"],
            },
          },
          opening_notes: {
            type: Type.ARRAY,
            description:
              "Slutsatser och förbättringsförslag för spelade öppningar.",
            items: {
              type: Type.OBJECT,
              properties: {
                opening: { type: Type.STRING },
                color: {
                  type: Type.STRING,
                  enum: ["white", "black"],
                },
                record: { type: Type.STRING },
                advice: { type: Type.STRING },
              },
              required: ["opening", "color", "record", "advice"],
            },
          },
          focus_areas: {
            type: Type.ARRAY,
            description: "Max 3 konkreta träningsområden med övningsförslag.",
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                drill_suggestion: { type: Type.STRING },
                priority: {
                  type: Type.STRING,
                  enum: ["high", "medium", "low"],
                },
              },
              required: ["title", "drill_suggestion", "priority"],
            },
          },
        },
        required: [
          "summary",
          "recurring_mistakes",
          "opening_notes",
          "focus_areas",
        ],
      },
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error("Gemini returnerade ett tomt svar.");
  }

  const parsed = JSON.parse(rawText) as GeneratedReportPayload;

  if (
    typeof parsed.summary !== "string" ||
    !Array.isArray(parsed.recurring_mistakes) ||
    !Array.isArray(parsed.opening_notes) ||
    !Array.isArray(parsed.focus_areas)
  ) {
    throw new Error("Gemini-svaret matchade inte förväntat rapportschema.");
  }

  const { data: insertedReport, error: insertError } = await supabase
    .from("chess_coach_reports")
    .insert({
      period_start: toIsoDate(sevenDaysAgo),
      period_end: toIsoDate(now),
      games_analyzed: games.length,
      summary: parsed.summary,
      recurring_mistakes: parsed.recurring_mistakes,
      opening_notes: parsed.opening_notes,
      focus_areas: parsed.focus_areas.slice(0, 3),
    })
    .select("id")
    .single();

  if (insertError) {
    throw new Error(`Kunde inte spara coachrapport: ${insertError.message}`);
  }

  console.log(
    `Sparade ny coachrapport (${insertedReport.id}) baserad på ${games.length} partier.`,
  );
}

main().catch((err) => {
  console.error("generate-report misslyckades:", err);
  process.exit(1);
});
