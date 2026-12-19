"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface ChessSyncButtonProps {
  hasGitHubToken: boolean;
}

export default function ChessSyncButton({
  hasGitHubToken,
}: ChessSyncButtonProps) {
  const router = useRouter();
  const [isTriggering, setIsTriggering] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
    actionsUrl?: string;
  } | null>(null);

  const handleSync = async () => {
    setIsTriggering(true);
    setStatus(null);

    try {
      const response = await fetch("/api/chess/sync", {
        method: "POST",
      });
      const data = (await response.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
        actionsUrl?: string;
      };

      if (!response.ok) {
        setStatus({
          type: "error",
          text: data.error || "Kunde inte starta synkningen.",
        });
        return;
      }

      setStatus({
        type: "success",
        text:
          data.message ||
          "Synkning startad i GitHub Actions! Ladda om om en stund.",
        actionsUrl: data.actionsUrl,
      });
    } catch {
      setStatus({
        type: "error",
        text: "Nätverksfel vid kontakt med servern.",
      });
    } finally {
      setIsTriggering(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleSync}
          disabled={isTriggering || !hasGitHubToken}
          title={
            hasGitHubToken
              ? "Starta Chess.com-synk, Stockfish-analys och ny rapport i GitHub Actions"
              : "GITHUB_TOKEN saknas i miljövariablerna"
          }
          className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm px-4 py-2 rounded-xl transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <span className={isTriggering ? "animate-spin inline-block" : ""}>
            🔄
          </span>
          {isTriggering ? "Startar synk..." : "Synka partier"}
        </button>

        {status?.type === "success" && (
          <button
            type="button"
            onClick={() => router.refresh()}
            className="bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 font-semibold text-xs sm:text-sm px-3 py-2 rounded-xl transition-colors cursor-pointer"
          >
            Uppdatera vy
          </button>
        )}
      </div>

      {!hasGitHubToken && (
        <p className="text-[11px] text-amber-700">
          Lägg till <code>GITHUB_TOKEN</code> i Vercel / <code>.env.local</code>{" "}
          för att aktivera knappen.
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
