import Link from "next/link";
import { createClient } from "@/lib/supabase-server";
import { buildTableLeaderboard } from "@/lib/tableScoring";
import { SeasonPredictionRow, StandingRow } from "@/types";
import SluttabellLeaderboard from "@/components/SluttabellLeaderboard";

export const dynamic = "force-dynamic";

export default async function SluttabellPage() {
  const supabase = await createClient();

  const [userRes, standingsRes, predictionsRes] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from("standings")
      .select("*")
      .order("position", { ascending: true }),
    supabase
      .from("season_predictions")
      .select(
        `
        user_id,
        team_id,
        position,
        profiles ( full_name, display_name, avatar_url )
      `,
      )
      .order("position", { ascending: true }),
  ]);

  const user = userRes.data.user;

  if (standingsRes.error) {
    console.error("Kunde inte hämta standings:", standingsRes.error);
  }
  if (predictionsRes.error) {
    console.error("Kunde inte hämta season_predictions:", predictionsRes.error);
  }

  const standings = (standingsRes.data ?? []) as StandingRow[];
  const predictions = (predictionsRes.data ??
    []) as unknown as SeasonPredictionRow[];

  const leaderboard = buildTableLeaderboard(standings, predictions);

  const latestUpdatedAt = standings.reduce<string | null>((latest, row) => {
    if (!row.updated_at) return latest;
    if (!latest || row.updated_at > latest) return row.updated_at;
    return latest;
  }, null);

  const formattedUpdatedAt = latestUpdatedAt
    ? new Date(latestUpdatedAt).toLocaleString("sv-SE", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <main className="min-h-screen bg-[#F8FAFC] py-8 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <Link
            href="/"
            className="group inline-flex items-center text-sm font-semibold text-gray-500 hover:text-blue-600 transition-colors"
          >
            <span className="transform group-hover:-translate-x-1 transition-transform inline-block mr-2">
              &larr;
            </span>
            Tillbaka till spelschemat
          </Link>

          {user && (
            <Link
              href="/season-prediction"
              className="text-sm font-semibold text-blue-600 hover:text-blue-700 transition-colors"
            >
              Min sluttabell &rarr;
            </Link>
          )}
        </div>

        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 shadow-lg shadow-emerald-500/20 mb-4 transform -rotate-3">
            <span className="text-3xl">📋</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 tracking-tight mb-2">
            Sluttabell-tippning
          </h1>
          <p className="text-sm text-gray-500">
            Topplista baserad på aktuell Premier League-tabell. Klicka på en
            deltagare för att se hela tabellen.
          </p>
          {formattedUpdatedAt && (
            <p className="text-xs text-gray-400 mt-2">
              Tabellen uppdaterad: {formattedUpdatedAt}
            </p>
          )}
        </div>

        <SluttabellLeaderboard
          entries={leaderboard}
          standings={standings}
          hasStandings={standings.length > 0}
        />
      </div>
    </main>
  );
}
