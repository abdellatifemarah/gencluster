import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

/**
 * Real PostgreSQL (PGlite, in-process) loaded with the production migrations.
 * The prelude below is the only test-only SQL: it stands in for the pieces Supabase
 * provides (roles, auth schema, auth.uid()). 0004_storage.sql is Supabase-only and skipped.
 */
const PRELUDE = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
`;

export const dir = path.resolve(__dirname, "../../supabase");

export const USERS = {
  alice: "a0000000-0000-4000-8000-000000000001",
  carol: "e0000000-0000-4000-8000-000000000005",
  bob: "b0000000-0000-4000-8000-000000000002",
  moderator: "c0000000-0000-4000-8000-000000000003",
  admin: "d0000000-0000-4000-8000-000000000004",
} as const;

export type Actor = keyof typeof USERS | "anon";

export async function createDb(options: { seed?: boolean } = {}) {
  const db = new PGlite();
  await db.exec(PRELUDE);
  // 0004 (storage) needs Supabase itself; everything else runs here.
  for (const file of [
    "0001_schema.sql",
    "0002_access.sql",
    "0003_workflow.sql",
    "0005_locale_en.sql",
    "0006_english.sql",
    "0007_family.sql",
  ]) {
    await db.exec(fs.readFileSync(path.join(dir, "migrations", file), "utf8"));
  }
  if (options.seed) await db.exec(fs.readFileSync(path.join(dir, "seed.sql"), "utf8"));
  for (const [name, id] of Object.entries(USERS)) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name}@example.test`]);
  }
  // Roles are assigned out of band by the owner, exactly as in production.
  await db.query("update public.user_profiles set role = 'moderator' where id = $1", [USERS.moderator]);
  await db.query("update public.user_profiles set role = 'admin' where id = $1", [USERS.admin]);

  /** Runs `fn` as a database role with the given user id, the way PostgREST does. */
  async function as<T>(actor: Actor, fn: (q: typeof query) => Promise<T>): Promise<T> {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [actor === "anon" ? "" : USERS[actor]]);
    await db.exec(actor === "anon" ? "set role anon" : "set role authenticated");
    try {
      return await fn(query);
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
    }
  }

  async function query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await db.query<R>(sql, params)).rows;
  }

  return { db, as, owner: query };
}

/** Resolves to the error message when the promise rejects, fails the test when it does not. */
export async function errorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected the statement to be refused, but it succeeded");
}
