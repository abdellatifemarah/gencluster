import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { isBackendConfigured, supabaseAnonKey, supabaseUrl } from "@/lib/env";

/**
 * Supabase client bound to the visitor's own session cookies. It only ever carries the
 * public anon key plus the user's JWT, so the database's row level security decides what
 * it can see. The service-role key is not used anywhere in this application.
 */
export async function getSupabase() {
  if (!isBackendConfigured()) return null;
  const store = await cookies();
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy
          // refreshes the session on the next request, so this is safe to ignore.
        }
      },
    },
  });
}

export type Role = "contributor" | "moderator" | "admin";
export type SessionUser = { id: string; email: string | null; role: Role };

/** The verified signed-in user (checked with the auth server, not just the cookie). */
export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const { data: role } = await supabase.rpc("current_role_name");
  return { id: data.user.id, email: data.user.email ?? null, role: (role as Role | null) ?? "contributor" };
}

export const isModeratorRole = (role: Role | undefined): boolean => role === "moderator" || role === "admin";
