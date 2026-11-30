import Link from "next/link";
import { redirect } from "next/navigation";
import {
  getAdminAuthStatus,
  listUsersWithEmail,
  type ClientSelectableUser,
} from "@/lib/admin-users";
import { getEmailFrom } from "@/lib/resend";
import AdminMailForm from "@/components/AdminMailForm";

export const dynamic = "force-dynamic";

export default async function AdminMailPage() {
  const { isAdmin, user } = await getAdminAuthStatus();

  if (!user) {
    redirect("/");
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen bg-[#F8FAFC] py-12 px-4 sm:px-6">
        <div className="max-w-lg mx-auto bg-white rounded-3xl border border-gray-100 shadow-sm p-8 text-center space-y-4">
          <div className="text-4xl">🔒</div>
          <h1 className="text-2xl font-extrabold text-gray-900">
            Åtkomst nekad
          </h1>
          <p className="text-sm text-gray-500">
            Den här sidan är endast tillgänglig för administratörer.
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

  const allUsersWithEmail = await listUsersWithEmail();

  // Strip email addresses before passing data to the client component
  const clientUsers: ClientSelectableUser[] = allUsersWithEmail.map((u) => ({
    id: u.id,
    name: u.name,
    avatarUrl: u.avatarUrl,
    isAdmin: u.isAdmin,
  }));

  return (
    <main className="min-h-screen bg-[#F8FAFC] py-8 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto">
        <Link
          href="/"
          className="group inline-flex items-center text-sm font-semibold text-gray-500 hover:text-blue-600 mb-8 transition-colors"
        >
          <span className="transform group-hover:-translate-x-1 transition-transform inline-block mr-2">
            &larr;
          </span>
          Tillbaka till spelschemat
        </Link>

        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 shadow-lg shadow-blue-500/20 mb-4 transform -rotate-3">
            <span className="text-3xl">✉️</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 tracking-tight mb-2">
            Admin: E-postutskick
          </h1>
          <p className="text-sm text-gray-500">
            Skicka ett anpassat mail via Resend till alla eller utvalda
            deltagare.
          </p>
        </div>

        <AdminMailForm
          users={clientUsers}
          senderAddress={getEmailFrom()}
          hasResendKey={Boolean(process.env.RESEND_API_KEY)}
        />
      </div>
    </main>
  );
}
