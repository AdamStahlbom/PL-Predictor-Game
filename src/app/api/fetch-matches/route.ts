// src/app/api/fetch-matches/route.ts
import { NextResponse } from "next/server";
import {
  syncPremierLeagueMatches,
  syncPremierLeagueStandings,
} from "@/services/footballService";
import {
  sendUpcomingGameweekReminders,
  type ReminderRunResult,
} from "@/services/reminderService";
import { createAdminClient } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");

  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const supabaseAdmin = createAdminClient();

  try {
    const syncedMatchesCount = await syncPremierLeagueMatches();
    const syncedStandingsCount = await syncPremierLeagueStandings();

    let reminderResult: ReminderRunResult | null = null;
    let reminderErrorMsg: string | null = null;

    try {
      reminderResult = await sendUpcomingGameweekReminders();
    } catch (reminderError: unknown) {
      reminderErrorMsg =
        reminderError instanceof Error
          ? reminderError.message
          : "Okänt fel vid utskick av påminnelser";
      console.error("Reminder sync failed:", reminderError);
    }

    const reminderSummary = reminderErrorMsg
      ? `reminders failed (${reminderErrorMsg})`
      : reminderResult?.skipped
        ? `reminders skipped (${reminderResult.reason})`
        : `sent ${reminderResult?.sentCount ?? 0} reminders`;

    const summaryMessage = `Successfully synced ${syncedMatchesCount} matches and ${syncedStandingsCount} standings rows; ${reminderSummary}`;

    const { error: dbError } = await supabaseAdmin.from("cron_logs").insert({
      status: reminderErrorMsg ? "warning" : "success",
      message: summaryMessage,
    });

    if (dbError) {
      console.error("Kunde inte skriva till cron_logs:", dbError.message);
    }

    return NextResponse.json({
      success: true,
      matchesSynced: syncedMatchesCount,
      standingsSynced: syncedStandingsCount,
      reminders: reminderResult,
      reminderError: reminderErrorMsg,
      message: summaryMessage,
    });
  } catch (error: unknown) {
    console.error("Fixture/standings sync failed:", error);

    const errorMessage =
      error instanceof Error
        ? error.message
        : "Internal Server Error while syncing matches and standings";

    await supabaseAdmin.from("cron_logs").insert({
      status: "error",
      message: errorMessage,
    });

    return NextResponse.json(
      { error: "Internal Server Error while syncing matches and standings" },
      { status: 500 },
    );
  }
}
