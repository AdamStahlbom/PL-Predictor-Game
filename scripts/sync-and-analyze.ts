import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { Chess } from "chess.js";
import type {
  BlunderSeverity,
  ChessColor,
  ChessPhase,
  ChessResult,
} from "../src/types/chess";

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

interface StockfishEval {
  bestMoveUci: string;
  scoreCp: number;
}

interface DetectedBlunder {
  move_number: number;
  fen_before: string;
  played_move_san: string;
  best_move_uci: string;
  best_move_san: string | null;
  eval_before_cp: number;
  eval_after_cp: number;
  eval_swing_cp: number;
  severity: BlunderSeverity;
  phase: ChessPhase;
}

const DRAW_RESULTS = new Set([
  "agreed",
  "repetition",
  "stalemate",
  "insufficient",
  "50move",
  "timevsinsufficient",
]);

class StockfishEngine {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = "";
  private lineListeners: ((line: string) => void)[] = [];

  constructor() {
    this.proc = spawn("stockfish", [], { stdio: ["pipe", "pipe", "pipe"] });

    this.proc.stdout.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        for (const listener of [...this.lineListeners]) {
          listener(line);
        }
      }
    });

    this.proc.stderr.on("data", (chunk: Buffer) => {
      const msg = chunk.toString("utf8").trim();
      if (msg) {
        console.error("[stockfish stderr]", msg);
      }
    });
  }

  private send(command: string) {
    this.proc.stdin.write(`${command}\n`);
  }

  private waitFor(predicate: (line: string) => boolean, timeoutMs = 30000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout waiting for Stockfish response (${timeoutMs}ms)`));
      }, timeoutMs);

      const onLine = (line: string) => {
        if (predicate(line)) {
          cleanup();
          resolve(line);
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        this.lineListeners = this.lineListeners.filter((l) => l !== onLine);
      };

      this.lineListeners.push(onLine);
    });
  }

  async init(): Promise<void> {
    const uciReady = this.waitFor((line) => line === "uciok");
    this.send("uci");
    await uciReady;

    const ready = this.waitFor((line) => line === "readyok");
    this.send("isready");
    await ready;
  }

  async evaluate(fen: string, depth = 12): Promise<StockfishEval> {
    let lastScoreCp = 0;

    const onInfo = (line: string) => {
      if (!line.startsWith("info ")) return;
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      if (mateMatch) {
        const mateIn = parseInt(mateMatch[1], 10);
        if (mateIn > 0) {
          lastScoreCp = Math.max(1000, 10000 - mateIn * 100);
        } else if (mateIn < 0) {
          lastScoreCp = Math.min(-1000, -10000 + Math.abs(mateIn) * 100);
        } else {
          lastScoreCp = -10000;
        }
        return;
      }

      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      if (cpMatch) {
        lastScoreCp = parseInt(cpMatch[1], 10);
      }
    };

    this.lineListeners.push(onInfo);

    try {
      const bestMovePromise = this.waitFor((line) => line.startsWith("bestmove "), 60000);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
      const bestMoveLine = await bestMovePromise;
      const parts = bestMoveLine.split(/\s+/);
      const bestMoveUci = parts[1] || "(none)";

      return {
        bestMoveUci,
        scoreCp: lastScoreCp,
      };
    } finally {
      this.lineListeners = this.lineListeners.filter((l) => l !== onInfo);
    }
  }

  close() {
    try {
      this.send("quit");
    } catch {
      // ignore
    }
    this.proc.kill();
  }
}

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

function detectPhase(chess: Chess, moveNumber: number): ChessPhase {
  if (moveNumber <= 10) return "opening";

  const board = chess.board();
  let minorAndMajorCount = 0;
  let queensCount = 0;

  for (const row of board) {
    for (const piece of row) {
      if (!piece) continue;
      if (piece.type === "q") {
        queensCount += 1;
        minorAndMajorCount += 1;
      } else if (piece.type === "r" || piece.type === "b" || piece.type === "n") {
        minorAndMajorCount += 1;
      }
    }
  }

  if (queensCount === 0 || minorAndMajorCount <= 6) {
    return "endgame";
  }

  return "middlegame";
}

function classifySwing(swingCp: number): BlunderSeverity | null {
  if (swingCp >= 250) return "blunder";
  if (swingCp >= 100) return "mistake";
  if (swingCp >= 50) return "inaccuracy";
  return null;
}

function uciToSan(fen: string, uci: string): string | null {
  if (!uci || uci === "(none)" || uci.length < 4) return null;
  try {
    const temp = new Chess(fen);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    const move = temp.move({ from, to, promotion });
    return move?.san ?? null;
  } catch {
    return null;
  }
}

async function analyzeGame(
  engine: StockfishEngine,
  pgn: string,
  playerColor: ChessColor,
): Promise<{
  blunders: DetectedBlunder[];
  accuracyEstimate: number;
  evalHistoryCp: number[];
}> {
  const fullGame = new Chess();
  fullGame.loadPgn(pgn);
  const history = fullGame.history({ verbose: true });

  const replay = new Chess();
  const blunders: DetectedBlunder[] = [];
  const cpLosses: number[] = [];

  // Per-half-move evaluation from White's perspective (+ = White, - = Black)
  // Index 0 = starting position, index i + 1 = position after half-move i
  const evalHistoryCp: (number | null)[] = new Array(history.length + 1).fill(
    null,
  );
  evalHistoryCp[0] = 20;

  const toWhitePerspective = (scoreFromSideToMove: number, sideToMove: "w" | "b") =>
    sideToMove === "w" ? scoreFromSideToMove : -scoreFromSideToMove;

  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    const isPlayerTurn =
      (playerColor === "white" && move.color === "w") ||
      (playerColor === "black" && move.color === "b");

    if (!isPlayerTurn) {
      replay.move(move);
      // If the game ends on the opponent's move, record the final position evaluation
      if (i === history.length - 1) {
        if (replay.isCheckmate()) {
          // Side to move (player) is checkmated -> opponent won
          evalHistoryCp[i + 1] = replay.turn() === "w" ? -10000 : 10000;
        } else if (replay.isDraw() || replay.isStalemate()) {
          evalHistoryCp[i + 1] = 0;
        } else {
          const finalEval = await engine.evaluate(replay.fen(), 12);
          evalHistoryCp[i + 1] = toWhitePerspective(
            finalEval.scoreCp,
            replay.turn(),
          );
        }
      }
      continue;
    }

    const moveNumber = Math.floor(i / 2) + 1;
    const fenBefore = replay.fen();
    const phase = detectPhase(replay, moveNumber);

    // Evaluate BEFORE player's move (Stockfish reports from side-to-move = player)
    const evalBefore = await engine.evaluate(fenBefore, 12);
    const evalBeforeCp = evalBefore.scoreCp;
    evalHistoryCp[i] = toWhitePerspective(evalBeforeCp, move.color);

    // Play the user's actual move
    replay.move(move);

    // Evaluate AFTER player's move (from player's perspective)
    let evalAfterCp: number;
    if (replay.isCheckmate()) {
      evalAfterCp = 10000;
    } else if (replay.isDraw() || replay.isStalemate()) {
      evalAfterCp = 0;
    } else {
      const evalAfter = await engine.evaluate(replay.fen(), 12);
      // Side to move is now opponent, so negate Stockfish score
      evalAfterCp = -evalAfter.scoreCp;
    }

    // Store eval after player's move from White's perspective
    evalHistoryCp[i + 1] =
      playerColor === "white" ? evalAfterCp : -evalAfterCp;

    const swingCp = evalBeforeCp - evalAfterCp;
    cpLosses.push(Math.max(0, Math.min(swingCp, 1000)));

    const severity = classifySwing(swingCp);
    if (severity) {
      blunders.push({
        move_number: moveNumber,
        fen_before: fenBefore,
        played_move_san: move.san,
        best_move_uci: evalBefore.bestMoveUci,
        best_move_san: uciToSan(fenBefore, evalBefore.bestMoveUci),
        eval_before_cp: evalBeforeCp,
        eval_after_cp: evalAfterCp,
        eval_swing_cp: swingCp,
        severity,
        phase,
      });
    }
  }

  // Fill any remaining null slots cleanly by carrying forward the previous eval
  const normalizedEvalHistory: number[] = [];
  let lastKnown = 20;
  for (const val of evalHistoryCp) {
    if (typeof val === "number" && Number.isFinite(val)) {
      lastKnown = Math.max(-10000, Math.min(10000, Math.round(val)));
    }
    normalizedEvalHistory.push(lastKnown);
  }

  // Keep top 5 most severe mistakes per game
  blunders.sort((a, b) => b.eval_swing_cp - a.eval_swing_cp);
  const topBlunders = blunders.slice(0, 5);

  const avgLoss =
    cpLosses.length > 0
      ? cpLosses.reduce((sum, val) => sum + val, 0) / cpLosses.length
      : 0;
  const accuracyEstimate = Number(
    Math.max(0, Math.min(100, 100 * Math.exp(-0.004 * avgLoss))).toFixed(2),
  );

  return {
    blunders: topBlunders,
    accuracyEstimate,
    evalHistoryCp: normalizedEvalHistory,
  };
}

async function main() {
  const username = process.env.CHESS_COM_USERNAME?.trim();
  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const contact = process.env.CHESS_COM_CONTACT || "adamstahlbom.se";

  if (!username || !supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Saknar obligatoriska miljövariabler: CHESS_COM_USERNAME, SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  const userAgent = `chess-coach/1.0 (username: ${username}; contact: ${contact})`;
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const months = getTargetArchiveMonths(new Date());
  const fetchedGames: ChessComGame[] = [];

  for (const { year, month } of months) {
    console.log(`Hämtar Chess.com-arkiv för ${username} (${year}-${String(month).padStart(2, "0")})...`);
    const games = await fetchMonthlyArchive(username, year, month, userAgent);
    fetchedGames.push(...games);
  }

  const standardGames = fetchedGames.filter(
    (g) => Boolean(g.url && g.pgn) && (!g.rules || g.rules === "chess"),
  );

  if (standardGames.length === 0) {
    console.log("Inga standardpartier hittades i arkivet.");
    return;
  }

  const urls = standardGames.map((g) => g.url);
  const { data: existingRows, error: existingError } = await supabase
    .from("chess_games")
    .select("chess_com_url")
    .in("chess_com_url", urls);

  if (existingError) {
    throw new Error(`Kunde inte kontrollera befintliga partier: ${existingError.message}`);
  }

  const existingUrlSet = new Set(
    (existingRows ?? []).map((r: { chess_com_url: string }) => r.chess_com_url),
  );

  const newGames = standardGames
    .filter((g) => !existingUrlSet.has(g.url))
    .sort((a, b) => a.end_time - b.end_time);

  if (newGames.length === 0) {
    console.log("Alla partier i arkivet är redan synkade och analyserade.");
    return;
  }

  console.log(`Hittade ${newGames.length} nya partier att analysera med Stockfish.`);

  const engine = new StockfishEngine();
  await engine.init();

  try {
    for (const game of newGames) {
      const isWhite =
        game.white.username.toLowerCase() === username.toLowerCase();
      const playerColor: ChessColor = isWhite ? "white" : "black";
      const playerInfo = isWhite ? game.white : game.black;
      const opponentInfo = isWhite ? game.black : game.white;
      const result = resolveResult(playerInfo.result);
      const openingName = extractOpeningName(game.pgn!);

      console.log(
        `Analyserar parti mot ${opponentInfo.username} (${playerColor}, ${result})...`,
      );

      let analysis: {
        blunders: DetectedBlunder[];
        accuracyEstimate: number;
        evalHistoryCp: number[];
      };
      try {
        analysis = await analyzeGame(engine, game.pgn!, playerColor);
      } catch (err) {
        console.error(`Kunde inte analysera parti ${game.url}:`, err);
        continue;
      }

      const { data: insertedGame, error: insertGameError } = await supabase
        .from("chess_games")
        .insert({
          chess_com_url: game.url,
          pgn: game.pgn!,
          time_class: game.time_class || "rapid",
          result,
          player_color: playerColor,
          player_rating: playerInfo.rating ?? null,
          opponent_username: opponentInfo.username ?? null,
          opponent_rating: opponentInfo.rating ?? null,
          opening_name: openingName,
          accuracy_estimate: analysis.accuracyEstimate,
          eval_history_cp: analysis.evalHistoryCp,
          played_at: new Date(game.end_time * 1000).toISOString(),
          stockfish_analyzed: true,
        })
        .select("id")
        .single();

      if (insertGameError || !insertedGame) {
        console.error(
          `Kunde inte spara parti ${game.url}:`,
          insertGameError?.message,
        );
        continue;
      }

      if (analysis.blunders.length > 0) {
        const blunderRows = analysis.blunders.map((b) => ({
          game_id: insertedGame.id,
          ...b,
        }));

        const { error: insertBlundersError } = await supabase
          .from("chess_blunders")
          .insert(blunderRows);

        if (insertBlundersError) {
          console.error(
            `Kunde inte spara blunders för parti ${insertedGame.id}:`,
            insertBlundersError.message,
          );
        }
      }

      console.log(
        `Sparade parti ${insertedGame.id} (${analysis.blunders.length} avvikelser, träffsäkerhet ~${analysis.accuracyEstimate}%).`,
      );
    }
  } finally {
    engine.close();
  }

  console.log("Synkning och Stockfish-analys slutförd.");
}

main().catch((err) => {
  console.error("sync-and-analyze misslyckades:", err);
  process.exit(1);
});
