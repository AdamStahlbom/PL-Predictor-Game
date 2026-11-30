import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";

export interface AdminUserRecord {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  isAdmin: boolean;
}

export interface ClientSelectableUser {
  id: string;
  name: string;
  avatarUrl: string | null;
  isAdmin: boolean;
}

interface ProfileRow {
  id: string;
  full_name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_admin: boolean | null;
}

export async function getAdminAuthStatus() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { isAdmin: false, user: null };
  }

  const supabaseAdmin = createAdminClient();
  const { data: profile, error } = await supabaseAdmin
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Kunde inte kontrollera admin-status:", error.message);
    return { isAdmin: false, user };
  }

  return {
    isAdmin: Boolean(profile?.is_admin),
    user,
  };
}

/**
 * Fetches all users with valid email addresses from auth.users (via service role)
 * merged with display names/avatars from profiles.
 * SERVER-ONLY: Never return the `email` field to client components.
 */
export async function listUsersWithEmail(): Promise<AdminUserRecord[]> {
  const supabaseAdmin = createAdminClient();

  const authUsers: { id: string; email?: string | null }[] = [];
  let page = 1;
  const perPage = 200;

  while (true) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error) {
      throw new Error(`Kunde inte hämta användare från auth.users: ${error.message}`);
    }

    const batch = data?.users ?? [];
    authUsers.push(...batch);

    if (batch.length < perPage) {
      break;
    }
    page += 1;
  }

  const { data: profilesData, error: profilesError } = await supabaseAdmin
    .from("profiles")
    .select("id, full_name, display_name, avatar_url, is_admin");

  if (profilesError) {
    throw new Error(`Kunde inte hämta profiler: ${profilesError.message}`);
  }

  const profileById = new Map<string, ProfileRow>();
  for (const profile of (profilesData ?? []) as ProfileRow[]) {
    profileById.set(profile.id, profile);
  }

  const users: AdminUserRecord[] = [];

  for (const authUser of authUsers) {
    if (!authUser.email) continue;

    const profile = profileById.get(authUser.id);
    // Only include users that exist in profiles (matches FK on reminder_logs & app users)
    if (!profile) continue;

    const name =
      profile.display_name ||
      profile.full_name ||
      `Spelare ${authUser.id.substring(0, 4)}`;

    users.push({
      id: authUser.id,
      email: authUser.email,
      name,
      avatarUrl: profile.avatar_url || null,
      isAdmin: Boolean(profile.is_admin),
    });
  }

  users.sort((a, b) => a.name.localeCompare(b.name, "sv-SE"));
  return users;
}
