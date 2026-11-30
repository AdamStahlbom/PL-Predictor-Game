import { NextResponse } from "next/server";
import { getAdminAuthStatus, listUsersWithEmail } from "@/lib/admin-users";
import { buildCustomEmail, sendEmailsInBatches } from "@/lib/resend";

export const dynamic = "force-dynamic";

interface SendEmailRequestBody {
  mode?: "all" | "selected";
  recipientIds?: unknown;
  subject?: unknown;
  message?: unknown;
}

export async function POST(request: Request) {
  const { isAdmin, user } = await getAdminAuthStatus();

  if (!user) {
    return NextResponse.json(
      { error: "Du måste vara inloggad." },
      { status: 401 },
    );
  }

  if (!isAdmin) {
    return NextResponse.json(
      { error: "Åtkomst nekad. Endast administratörer kan skicka e-post." },
      { status: 403 },
    );
  }

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json(
      { error: "RESEND_API_KEY är inte konfigurerad på servern." },
      { status: 500 },
    );
  }

  let body: SendEmailRequestBody;
  try {
    body = (await request.json()) as SendEmailRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Ogiltigt JSON-format i förfrågan." },
      { status: 400 },
    );
  }

  const mode = body.mode;
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";

  if (mode !== "all" && mode !== "selected") {
    return NextResponse.json(
      { error: "Ogiltigt mottagarval (måste vara 'all' eller 'selected')." },
      { status: 400 },
    );
  }

  if (subject.length < 1 || subject.length > 200) {
    return NextResponse.json(
      { error: "Ämnesraden måste vara mellan 1 och 200 tecken." },
      { status: 400 },
    );
  }

  if (message.length < 1 || message.length > 10000) {
    return NextResponse.json(
      { error: "Meddelandet måste vara mellan 1 och 10 000 tecken." },
      { status: 400 },
    );
  }

  const recipientIds = Array.isArray(body.recipientIds)
    ? body.recipientIds.filter((id): id is string => typeof id === "string")
    : [];

  if (mode === "selected" && recipientIds.length === 0) {
    return NextResponse.json(
      { error: "Välj minst en mottagare." },
      { status: 400 },
    );
  }

  try {
    const allUsers = await listUsersWithEmail();

    const selectedSet = new Set(recipientIds);
    const recipients =
      mode === "all"
        ? allUsers
        : allUsers.filter((u) => selectedSet.has(u.id));

    if (recipients.length === 0) {
      return NextResponse.json(
        { error: "Inga mottagare med giltig e-postadress hittades." },
        { status: 400 },
      );
    }

    const { html, text } = buildCustomEmail({ subject, message });

    const payloads = recipients.map((recipient) => ({
      to: recipient.email,
      subject,
      html,
      text,
    }));

    const result = await sendEmailsInBatches(payloads);

    if (result.sentCount === 0 && result.failedCount > 0) {
      return NextResponse.json(
        {
          error: result.errors[0] || "Kunde inte skicka e-postutskicket.",
          sentCount: 0,
          failedCount: result.failedCount,
        },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      sentCount: result.sentCount,
      failedCount: result.failedCount,
      totalRecipients: recipients.length,
      errors: result.errors,
    });
  } catch (error: unknown) {
    console.error("Admin send-email failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Internt serverfel vid e-postutskick.",
      },
      { status: 500 },
    );
  }
}
