import { Resend } from "resend";

const DEFAULT_EMAIL_FROM = "PL Tips <tips@adamstahlbom.se>";
const DEFAULT_SITE_URL = "https://www.adamstahlbom.se";

let resendClient: Resend | null = null;

export function getResendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("Miljövariabeln RESEND_API_KEY saknas.");
  }
  if (!resendClient) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

export function getEmailFrom(): string {
  return process.env.EMAIL_FROM || DEFAULT_EMAIL_FROM;
}

export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(
    /\/+$/,
    "",
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMessageToHtml(message: string): string {
  const normalized = message.replace(/\r\n/g, "\n").trim();
  const paragraphs = normalized.split(/\n{2,}/);

  return paragraphs
    .map((paragraph) => {
      const escaped = escapeHtml(paragraph).replace(/\n/g, "<br />");
      return `<p style="margin: 0 0 14px 0; line-height: 1.6; color: #374151; font-size: 15px;">${escaped}</p>`;
    })
    .join("");
}

function wrapEmailLayout(title: string, bodyHtml: string, siteUrl: string): string {
  return `<!DOCTYPE html>
<html lang="sv">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #ffffff; border-radius: 16px; border: 1px solid #e5e7eb; overflow: hidden;">
            <tr>
              <td style="background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%); padding: 24px 28px;">
                <p style="margin: 0; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #dbeafe;">
                  Premier League Tips
                </p>
                <h1 style="margin: 6px 0 0 0; font-size: 22px; font-weight: 800; color: #ffffff; line-height: 1.3;">
                  ${escapeHtml(title)}
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding: 28px;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding: 18px 28px; background-color: #f9fafb; border-top: 1px solid #f3f4f6; text-align: center;">
                <p style="margin: 0; font-size: 12px; color: #9ca3af;">
                  Skickat från <a href="${escapeHtml(siteUrl)}" style="color: #2563eb; text-decoration: none; font-weight: 600;">PL Tips</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildReminderEmail(params: {
  userName: string;
  gameweekId: number;
  firstKickOff: Date;
  tippedCount: number;
  totalMatches: number;
}): { subject: string; html: string; text: string } {
  const siteUrl = getSiteUrl();
  const tipUrl = `${siteUrl}/?gw=${params.gameweekId}`;

  const formattedKickOff = params.firstKickOff.toLocaleString("sv-SE", {
    timeZone: "Europe/Stockholm",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  const missingCount = Math.max(params.totalMatches - params.tippedCount, 0);
  const statusLine =
    params.tippedCount === 0
      ? `Du har ännu inte lagt några tips för <strong>Omgång ${params.gameweekId}</strong>.`
      : `Du har tippat <strong>${params.tippedCount} av ${params.totalMatches}</strong> matcher i <strong>Omgång ${params.gameweekId}</strong> (${missingCount} ${missingCount === 1 ? "match kvar" : "matcher kvar"}).`;

  const subject = `⏰ Glöm inte att tippa Omgång ${params.gameweekId}!`;

  const bodyHtml = `
    <p style="margin: 0 0 14px 0; font-size: 16px; font-weight: 700; color: #111827;">
      Hej ${escapeHtml(params.userName)}!
    </p>
    <p style="margin: 0 0 14px 0; line-height: 1.6; color: #374151; font-size: 15px;">
      ${statusLine}
    </p>
    <p style="margin: 0 0 24px 0; line-height: 1.6; color: #374151; font-size: 15px;">
      Omgångens första match drar igång <strong>${escapeHtml(formattedKickOff)}</strong>. Se till att lägga in dina tips innan avspark!
    </p>
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 0 0 20px 0;">
      <tr>
        <td style="border-radius: 12px; background-color: #2563eb;">
          <a href="${escapeHtml(tipUrl)}" style="display: inline-block; padding: 13px 24px; font-size: 15px; font-weight: 700; color: #ffffff; text-decoration: none;">
            Tippa Omgång ${params.gameweekId} &rarr;
          </a>
        </td>
      </tr>
    </table>
    <p style="margin: 0; font-size: 13px; color: #6b7280;">
      Lycka till i omgången! ⚽
    </p>
  `;

  const textStatus =
    params.tippedCount === 0
      ? `Du har ännu inte lagt några tips för Omgång ${params.gameweekId}.`
      : `Du har tippat ${params.tippedCount} av ${params.totalMatches} matcher i Omgång ${params.gameweekId} (${missingCount} kvar).`;

  const text = [
    `Hej ${params.userName}!`,
    "",
    textStatus,
    `Omgångens första match drar igång ${formattedKickOff}.`,
    "",
    `Tippa här: ${tipUrl}`,
    "",
    "Lycka till i omgången!",
  ].join("\n");

  return {
    subject,
    html: wrapEmailLayout(`Omgång ${params.gameweekId} startar snart!`, bodyHtml, siteUrl),
    text,
  };
}

export function buildCustomEmail(params: {
  subject: string;
  message: string;
}): { html: string; text: string } {
  const siteUrl = getSiteUrl();
  const formattedBody = formatMessageToHtml(params.message);

  const bodyHtml = `
    ${formattedBody}
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin-top: 24px;">
      <tr>
        <td style="border-radius: 12px; background-color: #2563eb;">
          <a href="${escapeHtml(siteUrl)}" style="display: inline-block; padding: 11px 20px; font-size: 14px; font-weight: 700; color: #ffffff; text-decoration: none;">
            Öppna PL Tips &rarr;
          </a>
        </td>
      </tr>
    </table>
  `;

  return {
    html: wrapEmailLayout(params.subject, bodyHtml, siteUrl),
    text: `${params.message.trim()}\n\nÖppna PL Tips: ${siteUrl}`,
  };
}

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendEmail(payload: EmailPayload): Promise<{ id?: string }> {
  const resend = getResendClient();
  const { data, error } = await resend.emails.send({
    from: getEmailFrom(),
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
  });

  if (error) {
    throw new Error(error.message || "Resend kunde inte skicka e-postmeddelandet.");
  }

  return { id: data?.id };
}

export async function sendEmailsInBatches(
  payloads: EmailPayload[],
): Promise<{ sentCount: number; failedCount: number; errors: string[] }> {
  if (payloads.length === 0) {
    return { sentCount: 0, failedCount: 0, errors: [] };
  }

  const resend = getResendClient();
  const from = getEmailFrom();
  const chunkSize = 100; // Resend batch API limit is 100 emails per request

  let sentCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  for (let i = 0; i < payloads.length; i += chunkSize) {
    const chunk = payloads.slice(i, i + chunkSize);

    if (chunk.length === 1) {
      try {
        await sendEmail(chunk[0]);
        sentCount += 1;
      } catch (err) {
        failedCount += 1;
        errors.push(err instanceof Error ? err.message : "Okänt fel vid utskick");
      }
      continue;
    }

    const { error } = await resend.batch.send(
      chunk.map((item) => ({
        from,
        to: item.to,
        subject: item.subject,
        html: item.html,
        text: item.text,
      })),
    );

    if (error) {
      failedCount += chunk.length;
      errors.push(error.message || "Batch-utskick misslyckades");
    } else {
      sentCount += chunk.length;
    }
  }

  return { sentCount, failedCount, errors };
}
