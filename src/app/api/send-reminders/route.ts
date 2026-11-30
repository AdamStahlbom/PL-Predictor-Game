import { NextResponse } from "next/server";
import { sendUpcomingGameweekReminders } from "@/services/reminderService";
import { createAdminClient } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");

  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const supabaseAdmin = createAdminClient();

  try {
    const result = await sendUpcomingGameweekReminders();

    const message = result.skipped
      ? `Reminder check skipped: ${result.reason}`
      : `Reminder check complete (GWs: ${result.gameweeksInWindow.join(", ") || "none"}): sent ${result.sentCount}, failed ${result.failedCount}`;

    await supabaseAdmin.from("cron_logs").insert({
      status: result.failedCount > 0 ? "warning" : "success",
      message,
    });

    return NextResponse.json({
      success: true,
      ...result,
      message,
    });
  } catch (error: unknown) {
    console.error("Send reminders failed:", error);
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Internal Server Error while sending reminders";

    await supabaseAdmin.from("cron_logs").insert({
      status: "error",
      message: errorMessage,
    });

    return NextResponse.json(
      { error: "Internal Server Error while sending reminders" },
      { status: 500 },
    );
  }
}
