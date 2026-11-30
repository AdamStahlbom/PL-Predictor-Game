"use client";

import { useState } from "react";
import type { ClientSelectableUser } from "@/lib/admin-users";
import { getFallbackAvatar } from "@/utils/avatar";

interface AdminMailFormProps {
  users: ClientSelectableUser[];
  senderAddress: string;
  hasResendKey: boolean;
}

interface SendFeedback {
  type: "success" | "warning" | "error";
  text: string;
}

export default function AdminMailForm({
  users,
  senderAddress,
  hasResendKey,
}: AdminMailFormProps) {
  const [mode, setMode] = useState<"all" | "selected">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<SendFeedback | null>(null);

  const recipientCount = mode === "all" ? users.length : selectedIds.length;

  const toggleUser = (userId: string) => {
    setSelectedIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  };

  const selectAll = () => setSelectedIds(users.map((u) => u.id));
  const clearSelection = () => setSelectedIds([]);

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!subject.trim()) {
      setFeedback({ type: "error", text: "Fyll i en ämnesrad." });
      return;
    }
    if (!message.trim()) {
      setFeedback({ type: "error", text: "Skriv ett meddelande." });
      return;
    }
    if (recipientCount === 0) {
      setFeedback({
        type: "error",
        text: "Välj minst en mottagare innan du skickar.",
      });
      return;
    }

    setShowConfirm(true);
  };

  const handleConfirmSend = async () => {
    setIsSending(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/admin/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          recipientIds: mode === "selected" ? selectedIds : undefined,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Kunde inte skicka utskicket.",
        });
        setShowConfirm(false);
        return;
      }

      if (data.failedCount > 0) {
        setFeedback({
          type: "warning",
          text: `Skickade ${data.sentCount} av ${data.totalRecipients} mail (${data.failedCount} misslyckades).`,
        });
      } else {
        setFeedback({
          type: "success",
          text: `✅ Utskick klart! ${data.sentCount} ${data.sentCount === 1 ? "mail" : "mail"} skickades.`,
        });
        setSubject("");
        setMessage("");
        if (mode === "selected") {
          setSelectedIds([]);
        }
      }
      setShowConfirm(false);
    } catch (err) {
      console.error("Failed to send admin email:", err);
      setFeedback({
        type: "error",
        text: "Nätverksfel vid utskick. Försök igen.",
      });
      setShowConfirm(false);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-5">
      {!hasResendKey && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-800">
          <p className="font-bold">RESEND_API_KEY saknas</p>
          <p className="text-xs text-amber-700 mt-0.5">
            Lägg till <code>RESEND_API_KEY</code> (och valfritt{" "}
            <code>EMAIL_FROM</code>) i <code>.env.local</code> / Vercel innan du
            skickar e-post.
          </p>
        </div>
      )}

      <form
        onSubmit={handleOpenConfirm}
        className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sm:p-6 space-y-6"
      >
        {/* Sender info */}
        <div className="flex items-center justify-between text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-3.5 py-2.5">
          <span>Avsändare</span>
          <span className="font-semibold text-gray-800 truncate ml-2">
            {senderAddress}
          </span>
        </div>

        {/* Recipient mode selector */}
        <div className="space-y-3">
          <label className="block text-sm font-bold text-gray-900">
            Mottagare
          </label>
          <div className="flex bg-gray-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setMode("all")}
              className={`flex-1 py-2 px-3 text-xs sm:text-sm font-bold rounded-lg transition-all cursor-pointer ${
                mode === "all"
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Alla användare ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setMode("selected")}
              className={`flex-1 py-2 px-3 text-xs sm:text-sm font-bold rounded-lg transition-all cursor-pointer ${
                mode === "selected"
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Välj användare ({selectedIds.length})
            </button>
          </div>

          {mode === "selected" && (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-3.5 py-2 bg-gray-50 border-b border-gray-200 text-xs">
                <span className="font-semibold text-gray-600">
                  {selectedIds.length} av {users.length} valda
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={selectAll}
                    className="font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Markera alla
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="font-semibold text-gray-500 hover:text-gray-700 cursor-pointer"
                  >
                    Rensa
                  </button>
                </div>
              </div>

              {users.length === 0 ? (
                <p className="p-4 text-sm text-gray-500 text-center">
                  Inga användare hittades.
                </p>
              ) : (
                <ul className="max-h-60 overflow-y-auto divide-y divide-gray-100">
                  {users.map((u) => {
                    const checked = selectedIds.includes(u.id);
                    const fallback = getFallbackAvatar(u.name, u.id);

                    return (
                      <li key={u.id}>
                        <label className="flex items-center justify-between px-3.5 py-2.5 hover:bg-gray-50 cursor-pointer transition-colors">
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleUser(u.id)}
                              className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            />
                            {u.avatarUrl ? (
                              <img
                                src={u.avatarUrl}
                                alt={u.name}
                                className="w-7 h-7 rounded-full object-cover border border-gray-100 shrink-0"
                              />
                            ) : (
                              <div
                                className={`w-7 h-7 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0 ${fallback.color}`}
                              >
                                {fallback.initial}
                              </div>
                            )}
                            <span className="text-sm font-semibold text-gray-800 truncate">
                              {u.name}
                            </span>
                          </div>
                          {u.isAdmin && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100 shrink-0">
                              Admin
                            </span>
                          )}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Subject */}
        <div className="space-y-1.5">
          <label
            htmlFor="mail-subject"
            className="block text-sm font-bold text-gray-900"
          >
            Ämnesrad
          </label>
          <input
            id="mail-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={200}
            placeholder="T.ex. Viktig info inför helgens omgång!"
            className="w-full px-4 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />
        </div>

        {/* Message */}
        <div className="space-y-1.5">
          <label
            htmlFor="mail-message"
            className="block text-sm font-bold text-gray-900"
          >
            Meddelande
          </label>
          <textarea
            id="mail-message"
            rows={7}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={10000}
            placeholder="Skriv ditt meddelande här...&#10;&#10;Tomma rader skapar nya stycken i e-postmallen."
            className="w-full px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-y"
          />
          <p className="text-xs text-gray-400">
            Radbrytningar och stycken formateras automatiskt i en HTML-mall med
            knapp till PL Tips.
          </p>
        </div>

        {feedback && (
          <div
            className={`rounded-xl p-3.5 text-sm font-semibold border ${
              feedback.type === "success"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : feedback.type === "warning"
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-red-50 text-red-700 border-red-200"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-gray-500">
            Skickas till{" "}
            <strong className="text-gray-800">{recipientCount}</strong>{" "}
            {recipientCount === 1 ? "användare" : "användare"}
          </span>

          <button
            type="submit"
            disabled={isSending || !hasResendKey || recipientCount === 0}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-6 py-2.5 rounded-xl text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
          >
            Skicka utskick
          </button>
        </div>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-mail-title"
        >
          <div className="bg-white rounded-2xl border border-gray-100 shadow-xl max-w-md w-full p-6 space-y-4">
            <h2
              id="confirm-mail-title"
              className="text-lg font-extrabold text-gray-900"
            >
              Bekräfta e-postutskick
            </h2>
            <p className="text-sm text-gray-600">
              Du är på väg att skicka e-post till{" "}
              <strong className="text-gray-900">
                {recipientCount}{" "}
                {recipientCount === 1 ? "användare" : "användare"}
              </strong>
              .
            </p>

            <div className="bg-gray-50 border border-gray-100 rounded-xl p-3.5 space-y-1.5 text-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Ämne
              </p>
              <p className="font-semibold text-gray-900 break-words">
                {subject.trim()}
              </p>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400 pt-2">
                Förhandsvisning
              </p>
              <p className="text-xs text-gray-600 whitespace-pre-line line-clamp-4">
                {message.trim()}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                disabled={isSending}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                Avbryt
              </button>
              <button
                type="button"
                onClick={handleConfirmSend}
                disabled={isSending}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2 rounded-xl text-sm transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSending ? "Skickar..." : "Ja, skicka nu"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
