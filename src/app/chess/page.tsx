import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase-server";
import { getChessAuthStatus } from "@/lib/admin-users";
import type { ChessGameWithBlunders } from "@/types/chess";
import ChessGamesList from "@/components/chess/ChessGamesList";
import ChessSubNav from "@/components/chess/ChessSubNav";
import ChessSyncButton from "@/components/chess/ChessSyncButton";

export const dynamic = "force-dynamic";

export default async function ChessPage() {
  const { isAdmin, hasChessAccess, user } = await getChessAuthStatus();

  if (!user) {
    redirect("/");
  }

  if (!hasChessAccess) {
    return (
      <main className="min-h-screen bg-[#F8FAFC] py-12 px-4 sm:px-6">
        <div className="max-w-lg mx-auto bg-white rounded-3xl border border-gray-100 shadow-sm p-8 text-center space-y-4">
          <div className="text-4xl">🔒</div>
          <h1 className="text-2xl font-extrabold text-gray-900">
            Åtkomst nekad
          </h1>
          <p className="text-sm text-gray-500">
            Du behöver schack-rollen (eller admin-behörighet) för att se denna
            sida.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-colors"
          >
            Tillbaka till startsidan
          </Link>
        </div>
      </main>
    );
  }

  const supabase = await createClient();

  const { data: gamesData, error: gamesError } = await supabase
    .from("chess_games")
    .select(
      `
      *,
      chess_blunders (*)
    `,
    )
    .order("played_at", { ascending: false });

  if (gamesError) {
    console.error("Kunde inte hämta schackpartier:", gamesError);
  }

  const games = (gamesData ?? []) as unknown as ChessGameWithBlunders[];

  const totalGames = games.length;
  const wins = games.filter((g) => g.result === "win").length;
  const losses = games.filter((g) => g.result === "loss").length;
  const draws = games.filter((g) => g.result === "draw").length;
  const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0;

  return (
    <main className="min-h-screen bg-[#F8FAFC] py-8 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-7">
        {/* Back link & Sync action */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <Link
            href="/"
            className="group inline-flex items-center text-sm font-semibold text-gray-500 hover:text-blue-600 transition-colors pt-2"
          >
            <span className="transform group-hover:-translate-x-1 transition-transform inline-block mr-2">
              &larr;
            </span>
            Tillbaka till startsidan
          </Link>

          <ChessSyncButton
            hasGitHubToken={Boolean(process.env.GITHUB_TOKEN)}
            hasChessUsername={Boolean(process.env.CHESS_COM_USERNAME)}
            isAdmin={isAdmin}
            showSyncButton={true}
            showReportButton={false}
          />
        </div>

        {/* Hero header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-slate-800 to-slate-600 shadow-lg shadow-slate-500/20 mb-2 transform -rotate-3">
            <span className="text-2xl">♟️</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 tracking-tight">
            Schackpartier
          </h1>
          <p className="text-sm text-gray-500">
            Spela upp dina Chess.com-partier och kör Stockfish-analys direkt i
            webbläsaren.
          </p>
        </div>

        {/* Sub-navigation: Partier (first) | Coachrapport */}
        <ChessSubNav activeTab="games" />

        {/* Overall stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-center">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Partier
            </p>
            <p className="text-2xl font-black text-gray-900 mt-1">
              {totalGames}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-center">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Vinstprocent
            </p>
            <p className="text-2xl font-black text-blue-600 mt-1">{winRate}%</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-center">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Vinst / Remi
            </p>
            <p className="text-2xl font-black text-emerald-600 mt-1">
              {wins} <span className="text-gray-300 font-normal">/</span>{" "}
              <span className="text-gray-600">{draws}</span>
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-center">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Förluster
            </p>
            <p className="text-2xl font-black text-red-600 mt-1">{losses}</p>
          </div>
        </div>

        {/* Games list — primary content */}
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-gray-900">
            Alla partier ({games.length})
          </h2>
          <ChessGamesList games={games} />
        </section>
      </div>
    </main>
  );
}
