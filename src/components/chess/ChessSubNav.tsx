import Link from "next/link";

interface ChessSubNavProps {
  activeTab: "games" | "report";
}

export default function ChessSubNav({ activeTab }: ChessSubNavProps) {
  return (
    <div className="flex bg-gray-100 p-1.5 rounded-2xl shadow-inner gap-1.5 max-w-md mx-auto">
      <Link
        href="/chess"
        className={`flex-1 py-2.5 px-4 text-center text-sm font-bold rounded-xl transition-all ${
          activeTab === "games"
            ? "bg-white text-gray-900 shadow-sm"
            : "text-gray-500 hover:text-gray-800 hover:bg-gray-200/50"
        }`}
      >
        ♟️ Partier
      </Link>
      <Link
        href="/chess/report"
        className={`flex-1 py-2.5 px-4 text-center text-sm font-bold rounded-xl transition-all ${
          activeTab === "report"
            ? "bg-white text-gray-900 shadow-sm"
            : "text-gray-500 hover:text-gray-800 hover:bg-gray-200/50"
        }`}
      >
        🧠 Coachrapport
      </Link>
    </div>
  );
}
