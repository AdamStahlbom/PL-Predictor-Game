import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase-server";
import { getChessAuthStatus } from "@/lib/admin-users";
import type {
  ChessCoachReport,
  ChessGameWithBlunders,
  FocusArea,
} from "@/types/chess";
import ChessGamesList from "@/components/chess/ChessGamesList";
import ChessSyncButton from "@/components/chess/ChessSyncButton";

export const dynamic = "force-dynamic";

function priorityBadge(priority: FocusArea["priority"]) {
  if (priority === "high") {
    return {
      label: "Hög prioritet",
      cls: "bg-red-100 text-red-700 border-red-200",
    };
  }
  if (priority === "medium") {
    return {
      label: "Medel prioritet",
      cls: "bg-amber-100 text-amber-800 border-amber-200",
    };
  }
  return {
    label: "Låg prioritet",
    cls: "bg-emerald-100 text-emerald-700 border-emerald-200",
  };
}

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

  const [reportRes, statsRes, gamesRes] = await Promise.all([
    supabase
      .from("chess_coach_reports")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("chess_games").select("result"),
    supabase
      .from("chess_games")
      .select(
        `
        *,
        chess_blunders (*)
      `,
      )
      .order("played_at", { ascending: false }),
  ]);

  if (reportRes.error) {
    console.error("Kunde inte hämta coachrapport:", reportRes.error);
  }
  if (statsRes.error) {
    console.error("Kunde inte hämta schackstatistik:", statsRes.error);
  }
  if (gamesRes.error) {
    console.error("Kunde inte hämta schackpartier:", gamesRes.error);
  }

  const report = (reportRes.data ?? null) as ChessCoachReport | null;
  const allResults = (statsRes.data ?? []) as { result: string }[];
  const games = (gamesRes.data ?? []) as unknown as ChessGameWithBlunders[];

  const totalGames = allResults.length;
  const wins = allResults.filter((r) => r.result === "win").length;
  const losses = allResults.filter((r) => r.result === "loss").length;
  const draws = allResults.filter((r) => r.result === "draw").length;
  const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0;

  const whiteOpenings = (report?.opening_notes ?? []).filter(
    (n) => n.color === "white",
  );
  const blackOpenings = (report?.opening_notes ?? []).filter(
    (n) => n.color === "black",
  );

  return (
    <main className="min-h-screen bg-[#F8FAFC] py-8 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-8">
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
          />
        </div>

        {/* Hero header */}
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-slate-800 to-slate-600 shadow-lg shadow-slate-500/20 mb-4 transform -rotate-3">
            <span className="text-3xl">♟️</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 tracking-tight mb-2">
            Schackcoach &amp; Analys
          </h1>
          <p className="text-sm text-gray-500">
            Stockfish-analys av dina Chess.com-partier kombinerat med
            pedagogiska veckorapporter.
          </p>
        </div>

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

        {/* Section 1: Latest Coach Report */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold text-gray-900">
              1. Senaste Coachrapporten
            </h2>
            {report && (
              <span className="text-xs font-semibold text-gray-500 bg-white border border-gray-200 px-3 py-1 rounded-full">
                {report.period_start} – {report.period_end} ·{" "}
                {report.games_analyzed} partier analyserade
              </span>
            )}
          </div>

          {!report ? (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm text-sm text-gray-500">
              Ingen coachrapport har genererats ännu. När GitHub
              Actions-jobbet har analyserat nya partier visas veckans rapport
              här.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sm:p-6">
                <p className="text-sm sm:text-base text-gray-700 leading-relaxed whitespace-pre-line">
                  {report.summary}
                </p>
              </div>

              {report.focus_areas.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {report.focus_areas.slice(0, 3).map((area, idx) => {
                    const badge = priorityBadge(area.priority);
                    return (
                      <div
                        key={idx}
                        className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <span
                            className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <h3 className="font-extrabold text-gray-900 text-base">
                            {area.title}
                          </h3>
                          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                            {area.drill_suggestion}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 2: Recurring Mistakes */}
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-gray-900">
            2. Återkommande misstag
          </h2>

          {!report || report.recurring_mistakes.length === 0 ? (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm text-sm text-gray-500">
              Inga återkommande misstagsmönster rapporterade ännu.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {report.recurring_mistakes.map((mistake, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-gray-900 text-sm sm:text-base">
                      {mistake.theme}
                    </h3>
                    <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-red-50 text-red-700 border border-red-200 shrink-0">
                      {mistake.count}x
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                    {mistake.description}
                  </p>
                  <div className="pt-1">
                    <span className="inline-block text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 px-2.5 py-1 rounded-lg">
                      Exempel: <code>{mistake.example_move}</code>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Opening Stats */}
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-gray-900">
            3. Öppningsstatistik
          </h2>

          {!report || report.opening_notes.length === 0 ? (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm text-sm text-gray-500">
              Ingen öppningsstatistik tillgänglig ännu.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* White openings */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-gray-50/80 border-b border-gray-100 font-extrabold text-sm text-gray-900">
                  ⬜ Vita pjäser
                </div>
                {whiteOpenings.length === 0 ? (
                  <p className="p-5 text-xs text-gray-500">
                    Inga anteckningar för vita partier i senaste rapporten.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {whiteOpenings.map((note, idx) => (
                      <div key={idx} className="p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-gray-900">
                            {note.opening}
                          </span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100 shrink-0">
                            {note.record}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 leading-relaxed">
                          {note.advice}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Black openings */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-gray-50/80 border-b border-gray-100 font-extrabold text-sm text-gray-900">
                  ⬛ Svarta pjäser
                </div>
                {blackOpenings.length === 0 ? (
                  <p className="p-5 text-xs text-gray-500">
                    Inga anteckningar för svarta partier i senaste rapporten.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {blackOpenings.map((note, idx) => (
                      <div key={idx} className="p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-gray-900">
                            {note.opening}
                          </span>
                          <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                            {note.record}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 leading-relaxed">
                          {note.advice}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Section 4: Recent Games */}
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-gray-900">
            4. Senaste partierna ({games.length})
          </h2>
          <ChessGamesList games={games} />
        </section>
      </div>
    </main>
  );
}
