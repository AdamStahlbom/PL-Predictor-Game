import { createAdminClient } from "@/lib/supabase-admin";
import { listUsersWithEmail } from "@/lib/admin-users";
import { buildReminderEmail, sendEmail } from "@/lib/resend";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

interface MatchScheduleRow {
  id: number;
  gameweek_id: number;
  kick_off: string;
}

export interface ReminderRunResult {
  skipped: boolean;
  reason?: string;
  gameweeksInWindow: number[];
  sentCount: number;
  failedCount: number;
}

export async function sendUpcomingGameweekReminders(): Promise<ReminderRunResult> {
  if (!process.env.RESEND_API_KEY) {
    return {
      skipped: true,
      reason: "RESEND_API_KEY saknas i miljövariablerna",
      gameweeksInWindow: [],
      sentCount: 0,
      failedCount: 0,
    };
  }

  const supabaseAdmin = createAdminClient();
  const now = new Date();
  const nowMs = now.getTime();
  const lookbackIso = new Date(nowMs - SEVEN_DAYS_MS).toISOString();

  // Fetch recent & upcoming matches so we always find the true earliest kick_off per gameweek
  const { data: matchesData, error: matchesError } = await supabaseAdmin
    .from("matches")
    .select("id, gameweek_id, kick_off")
    .gte("kick_off", lookbackIso)
    .order("kick_off", { ascending: true });

  if (matchesError) {
    throw new Error(`Kunde inte hämta matcher för påminnelser: ${matchesError.message}`);
  }

  const matches = (matchesData ?? []) as MatchScheduleRow[];
  if (matches.length === 0) {
    return {
      skipped: false,
      gameweeksInWindow: [],
      sentCount: 0,
      failedCount: 0,
    };
  }

  // Group matches by gameweek_id and identify each gameweek's earliest kick_off
  const gameweekMap = new Map<
    number,
    { matchIds: number[]; firstKickOff: Date }
  >();

  for (const match of matches) {
    if (!match.gameweek_id || !match.kick_off) continue;
    const kickOffDate = new Date(match.kick_off);
    if (Number.isNaN(kickOffDate.getTime())) continue;

    const existing = gameweekMap.get(match.gameweek_id);
    if (!existing) {
      gameweekMap.set(match.gameweek_id, {
        matchIds: [match.id],
        firstKickOff: kickOffDate,
      });
    } else {
      existing.matchIds.push(match.id);
      if (kickOffDate.getTime() < existing.firstKickOff.getTime()) {
        existing.firstKickOff = kickOffDate;
      }
    }
  }

  // Filter to gameweeks starting within the next 24h (and not yet started)
  const qualifyingGameweeks = Array.from(gameweekMap.entries())
    .filter(([, info]) => {
      const diffMs = info.firstKickOff.getTime() - nowMs;
      return diffMs > 0 && diffMs <= TWENTY_FOUR_HOURS_MS;
    })
    .sort(([gwA], [gwB]) => gwA - gwB);

  if (qualifyingGameweeks.length === 0) {
    return {
      skipped: false,
      gameweeksInWindow: [],
      sentCount: 0,
      failedCount: 0,
    };
  }

  const users = await listUsersWithEmail();
  if (users.length === 0) {
    return {
      skipped: false,
      gameweeksInWindow: qualifyingGameweeks.map(([gw]) => gw),
      sentCount: 0,
      failedCount: 0,
    };
  }

  let sentCount = 0;
  let failedCount = 0;

  for (const [gameweekId, info] of qualifyingGameweeks) {
    const totalMatches = info.matchIds.length;

    const [predictionsRes, logsRes] = await Promise.all([
      supabaseAdmin
        .from("predictions")
        .select("user_id, match_id")
        .in("match_id", info.matchIds),
      supabaseAdmin
        .from("reminder_logs")
        .select("user_id")
        .eq("gameweek_id", gameweekId),
    ]);

    if (predictionsRes.error) {
      throw new Error(
        `Kunde inte hämta tips för omgång ${gameweekId}: ${predictionsRes.error.message}`,
      );
    }
    if (logsRes.error) {
      throw new Error(
        `Kunde inte läsa reminder_logs för omgång ${gameweekId}: ${logsRes.error.message}`,
      );
    }

    const tippedMatchIdsByUser = new Map<string, Set<number>>();
    for (const pred of predictionsRes.data ?? []) {
      let set = tippedMatchIdsByUser.get(pred.user_id);
      if (!set) {
        set = new Set<number>();
        tippedMatchIdsByUser.set(pred.user_id, set);
      }
      set.add(pred.match_id);
    }

    const alreadyRemindedUserIds = new Set(
      (logsRes.data ?? []).map((row) => row.user_id),
    );

    const recipients = users.filter((user) => {
      if (alreadyRemindedUserIds.has(user.id)) return false;
      const tippedCount = tippedMatchIdsByUser.get(user.id)?.size ?? 0;
      return tippedCount < totalMatches;
    });

    for (const user of recipients) {
      // Claim the log row first so concurrent cron executions can never double-send
      const { error: claimError } = await supabaseAdmin
        .from("reminder_logs")
        .insert({
          gameweek_id: gameweekId,
          user_id: user.id,
        });

      if (claimError) {
        // 23505 = unique_violation -> already claimed/sent by another run
        if (claimError.code === "23505") {
          continue;
        }
        console.error(
          `Kunde inte reservera reminder_logs för user ${user.id} (GW ${gameweekId}):`,
          claimError.message,
        );
        failedCount += 1;
        continue;
      }

      const tippedCount = tippedMatchIdsByUser.get(user.id)?.size ?? 0;
      const emailContent = buildReminderEmail({
        userName: user.name,
        gameweekId,
        firstKickOff: info.firstKickOff,
        tippedCount,
        totalMatches,
      });

      try {
        await sendEmail({
          to: user.email,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
        });
        sentCount += 1;
      } catch (sendError) {
        console.error(
          `Kunde inte skicka påminnelsemail till user ${user.id} (GW ${gameweekId}):`,
          sendError,
        );
        // Roll back the claim so a subsequent cron run can retry
        await supabaseAdmin
          .from("reminder_logs")
          .delete()
          .eq("gameweek_id", gameweekId)
          .eq("user_id", user.id);
        failedCount += 1;
      }
    }
  }

  return {
    skipped: false,
    gameweeksInWindow: qualifyingGameweeks.map(([gw]) => gw),
    sentCount,
    failedCount,
  };
}
