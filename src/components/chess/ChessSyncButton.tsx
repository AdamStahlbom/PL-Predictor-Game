"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface ChessSyncButtonProps {
  hasGitHubToken: boolean;
  hasChessUsername: boolean;
  isAdmin: boolean;
  showSyncButton?: boolean;
  showReportButton?: boolean;
}

export default function ChessSyncButton({
  hasGitHubToken,
  hasChessUsername,
  isAdmin,
  showSyncButton = true,
  showReportButton = true,
}: ChessSyncButtonProps) {
  const router = useRouter();
  const [activeWorkflow, setActiveWorkflow] = useState<
    "sync" | "report" | null
  >(null);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
    actionsUrl?: string;
  } | null>(null);

  const handleDispatch = async (workflow: "sync" | "report") => {
    setActiveWorkflow(workflow);
    setStatus(null);

    try {
      const response = await fetch("/api/chess/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflow }),
      });
      const data = (await response.json()) as {
        success?: boolean;
        syncedCount?: number;
        message?: string;
        error?: string;
        actionsUrl?: string;
      };

      if (!response.ok) {
        setStatus({
          type: "error",
          text: data.error || "Kunde inte slutföra begäran.",
        });
        return;
      }

      setStatus({
        type: "success",
        text:
          data.message ||
          (workflow === "sync"
            ? "Synkning slutförd!"
            : "Rapportgenerering startad i GitHub Actions!"),
        actionsUrl: data.actionsUrl,
      });

      if (workflow === "sync" && (data.syncedCount ?? 0) > 0) {
        router.refresh();
      }
    } catch {
      setStatus({
        type: "error",
        text: "Nätverksfel vid kontakt med servern.",
      });
    } finally {
      setActiveWorkflow(null);
    }
  };

  const isBusy = activeWorkflow !== null;

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showSyncButton && (
          <button
            type="button"
            onClick={() => handleDispatch("sync")}
            disabled={isBusy || !hasChessUsername}
            title={
              hasChessUsername
                ? "Hämta nya PGN-partier direkt från Chess.com"
                : "CHESS_COM_USERNAME saknas i miljövariablerna"
            }
            className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm px-4 py-2 rounded-xl transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span
              className={
                activeWorkflow === "sync" ? "animate-spin inline-block" : ""
              }
            >
              🔄
            </span>
            {activeWorkflow === "sync" ? "Synkar..." : "Synka partier"}
          </button>
        )}

        {showReportButton && isAdmin && (
          <button
            type="button"
            onClick={() => handleDispatch("report")}
            disabled={isBusy || !hasGitHubToken}
            title={
              hasGitHubToken
                ? "Generera en ny Gemini-coachrapport (chess-report.yml)"
                : "GITHUB_TOKEN saknas i miljövariablerna"
            }
            className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 font-semibold text-xs sm:text-sm px-3.5 py-2 rounded-xl transition-colors shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span>✨</span>
            {activeWorkflow === "report"
              ? "Startar rapport..."
              : "Generera ny rapport"}
          </button>
        )}
      </div>

      {showSyncButton && !hasChessUsername && (
        <p className="text-[11px] text-amber-700">
          Lägg till <code>CHESS_COM_USERNAME</code> i Vercel /{" "}
          <code>.env.local</code> för att synka partier.
        </p>
      )}

      {status && (
        <div
          className={`text-xs font-medium px-3.5 py-2 rounded-xl border max-w-md text-right ${
            status.type === "success"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : "bg-red-50 text-red-700 border-red-200"
          }`}
        >
          <p>{status.text}</p>
          {status.actionsUrl && (
            <a
              href={status.actionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block mt-1 font-bold underline hover:text-emerald-900"
            >
              Följ körningen på GitHub Actions ↗
            </a>
          )}
        </div>
      )}
    </div>
  );
}
