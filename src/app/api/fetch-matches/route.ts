// src/app/api/fetch-matches/route.ts
import { NextResponse } from "next/server";
import {
  syncPremierLeagueMatches,
  syncPremierLeagueStandings,
} from "@/services/footballService";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");

  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  try {
    const syncedMatchesCount = await syncPremierLeagueMatches();
    const syncedStandingsCount = await syncPremierLeagueStandings();

    const summaryMessage = `Successfully synced ${syncedMatchesCount} matches and ${syncedStandingsCount} standings rows`;

    const { error: dbError } = await supabaseAdmin.from("cron_logs").insert({
      status: "success",
      message: summaryMessage,
    });

    if (dbError) {
      console.error("Kunde inte skriva till cron_logs:", dbError.message);
    }

    return NextResponse.json({
      success: true,
      matchesSynced: syncedMatchesCount,
      standingsSynced: syncedStandingsCount,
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
