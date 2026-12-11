"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import type { ActionState } from "@/lib/actions";
import { isBackendConfigured } from "@/lib/env";
import { processImageUpload } from "@/lib/media";
import { getSessionUser, getSupabase } from "@/lib/supabase/server";
import { isSlug, isUuid } from "@/lib/validation";

/**
 * Server actions for private family spaces. They are thin: every permission check, the
 * feature flag and the audit entry live in the database functions they call.
 */

const fail = (error: string): ActionState => ({ ok: false, error });
const saved: ActionState = { ok: true, message: "saved" };
const str = (f: FormData, name: string, max = 2000): string => {
  const v = f.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
};
const localeOf = (f: FormData): Locale => {
  const v = str(f, "lang", 5);
  return isLocale(v) ? v : defaultLocale;
};
const dbError = (message: string | undefined): string => {
  const code = message?.trim() ?? "";
  return /^[a-z_]{3,40}$/.test(code) ? code : "generic";
};
const intOrNull = (f: FormData, name: string): number | null | "bad" => {
  const v = str(f, name, 6);
  if (!v) return null;
  return /^\d{1,4}$/.test(v) ? Number(v) : "bad";
};

type Client = NonNullable<Awaited<ReturnType<typeof getSupabase>>>;
type Session = { error: string } | { user: { id: string }; supabase: Client };

async function session(): Promise<Session> {
  if (!isBackendConfigured()) return { error: "backend_not_configured" };
  const user = await getSessionUser();
  const supabase = await getSupabase();
  if (!user || !supabase) return { error: "not_authenticated" };
  return { user, supabase };
}

const spacePath = (locale: Locale, space: string) => `/${locale}/family/${space}`;

/** Removes files that the database reported as orphaned by a deletion. Best effort. */
async function removeFiles(supabase: Client, keys: unknown) {
  const list = Array.isArray(keys)
    ? keys.filter((k): k is string => typeof k === "string")
    : typeof keys === "string"
      ? [keys]
      : [];
  if (list.length) await supabase.storage.from("family-media").remove(list);
}

export async function createSpaceAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const { data, error } = await s.supabase.rpc("create_family_space", { p_name: str(f, "name", 120) });
  if (error) return fail(dbError(error.message));
  redirect(spacePath(localeOf(f), data as string));
}

export async function renameSpaceAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  if (!isUuid(space)) return fail("not_found");
  const { error } = await s.supabase.rpc("rename_family_space", { p_space: space, p_name: str(f, "name", 120) });
  if (error) return fail(dbError(error.message));
  revalidatePath(spacePath(localeOf(f), space));
  return saved;
}

export async function deleteSpaceAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  if (!isUuid(space)) return fail("not_found");
  // Typing the name guards against deleting the wrong space by accident.
  const { data: row } = await s.supabase.from("family_spaces").select("name").eq("id", space).maybeSingle();
  if (!row) return fail("not_found");
  if (str(f, "confirm", 120) !== row.name) return fail("name_mismatch");
  const { data: me } = await s.supabase
    .from("family_members")
    .select("role")
    .eq("space_id", space)
    .eq("user_id", s.user.id)
    .maybeSingle();
  if (me?.role !== "owner") return fail("not_authorized");
  // Files go first: once the space is gone, nobody has the right to remove them any more.
  const bucket = s.supabase.storage.from("family-media");
  for (let round = 0; round < 20; round++) {
    const { data: files, error: listError } = await bucket.list(space, { limit: 100 });
    if (listError) return fail("generic");
    if (!files?.length) break;
    const { error: removeError } = await bucket.remove(files.map((x) => `${space}/${x.name}`));
    if (removeError) return fail("generic");
  }
  const { error } = await s.supabase.rpc("delete_family_space", { p_space: space });
  if (error) return fail(dbError(error.message));
  redirect(`/${localeOf(f)}/family`);
}

/** On success `data` carries the invitation token, shown once to the owner. */
export async function createInviteAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  if (!isUuid(space)) return fail("not_found");
  const { data, error } = await s.supabase.rpc("create_family_invitation", {
    p_space: space,
    p_role: str(f, "role", 10),
    p_days: 7,
  });
  if (error) return fail(dbError(error.message));
  const row = (Array.isArray(data) ? data[0] : data) as { token?: string } | null;
  if (!row?.token) return fail("generic");
  revalidatePath(spacePath(localeOf(f), space));
  return { ok: true, message: "invite", data: row.token };
}

export async function revokeInviteAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const id = str(f, "id", 40);
  if (!isUuid(id)) return fail("not_found");
  const { error } = await s.supabase.rpc("revoke_family_invitation", { p_invitation: id });
  if (error) return fail(dbError(error.message));
  revalidatePath(spacePath(localeOf(f), str(f, "space", 40)));
  return saved;
}

export async function acceptInviteAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const token = str(f, "token", 100);
  if (!/^[0-9a-f]{64}$/.test(token)) return fail("invitation_invalid");
  const { data, error } = await s.supabase.rpc("accept_family_invitation", { p_token: token });
  if (error) return fail(dbError(error.message));
  const name = str(f, "display_name", 80);
  if (name) await s.supabase.rpc("set_family_display_name", { p_space: data as string, p_name: name });
  redirect(spacePath(localeOf(f), data as string));
}

export async function memberAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  const user = str(f, "user", 40);
  const op = str(f, "op", 20);
  const locale = localeOf(f);
  if (!isUuid(space)) return fail("not_found");
  let error: { message: string } | null = null;
  if (op === "role" && isUuid(user)) {
    ({ error } = await s.supabase.rpc("set_family_member_role", {
      p_space: space,
      p_user: user,
      p_role: str(f, "role", 10),
    }));
  } else if (op === "remove" && isUuid(user)) {
    ({ error } = await s.supabase.rpc("remove_family_member", { p_space: space, p_user: user }));
    if (!error && user === s.user.id) redirect(`/${locale}/family`);
  } else if (op === "profile") {
    ({ error } = await s.supabase.rpc("set_family_display_name", {
      p_space: space,
      p_name: str(f, "display_name", 80),
    }));
    if (!error)
      ({ error } = await s.supabase.rpc("set_family_notify", { p_space: space, p_opt_in: f.get("notify") === "on" }));
  } else {
    return fail("invalid_payload");
  }
  if (error) return fail(dbError(error.message));
  revalidatePath(spacePath(locale, space));
  return saved;
}

export async function savePersonAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  const id = str(f, "id", 40);
  if (!isUuid(space) || (id && !isUuid(id))) return fail("not_found");
  const dates: Record<string, number | null> = {};
  for (const key of ["birth_year", "birth_month", "birth_day", "death_year", "death_month", "death_day"]) {
    const v = intOrNull(f, key);
    if (v === "bad") return fail("invalid_date");
    dates[key] = v;
  }
  const linked = str(f, "linked_slug", 120).toLowerCase();
  if (linked && !isSlug(linked)) return fail("target_not_found");
  const { error } = await s.supabase.rpc("save_family_person", {
    p_space: space,
    p_id: id || null,
    p: {
      full_name: str(f, "full_name", 200),
      is_living: f.get("is_living") === "on",
      consent_given: f.get("consent_given") === "on",
      consent_note: str(f, "consent_note", 1000),
      note: str(f, "note", 4000),
      linked_slug: linked,
      ...dates,
    },
  });
  if (error) return fail(dbError(error.message));
  const locale = localeOf(f);
  revalidatePath(spacePath(locale, space));
  redirect(`${spacePath(locale, space)}?notice=saved#people`);
}

export async function personAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const id = str(f, "id", 40);
  const op = str(f, "op", 20);
  if (!isUuid(id) || !["delete", "withdraw"].includes(op)) return fail("not_found");
  const { data, error } =
    op === "withdraw"
      ? await s.supabase.rpc("withdraw_family_consent", { p_person: id })
      : await s.supabase.rpc("delete_family_person", { p_person: id });
  if (error) return fail(dbError(error.message));
  await removeFiles(s.supabase, data);
  revalidatePath(spacePath(localeOf(f), str(f, "space", 40)));
  return saved;
}

export async function relationAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  if (!isUuid(space)) return fail("not_found");
  let error: { message: string } | null;
  if (str(f, "op", 10) === "delete") {
    const id = str(f, "id", 40);
    if (!isUuid(id)) return fail("not_found");
    ({ error } = await s.supabase.rpc("delete_family_relation", { p_relation: id }));
  } else {
    const from = str(f, "from", 40);
    const to = str(f, "to", 40);
    if (!isUuid(from) || !isUuid(to)) return fail("target_not_found");
    ({ error } = await s.supabase.rpc("save_family_relation", {
      p_space: space,
      p_from: from,
      p_to: to,
      p_type: str(f, "type", 10),
      p_note: str(f, "note", 500),
    }));
  }
  if (error) return fail(dbError(error.message));
  revalidatePath(spacePath(localeOf(f), space));
  return saved;
}

/** Called by the constellation component. An empty list restores the automatic layout. */
export async function saveLayout(space: string, layout: { id: string; x: number; y: number }[]): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  if (!isUuid(space) || !Array.isArray(layout) || layout.length > 500) return fail("invalid_payload");
  const clean = layout
    .filter((p) => p && isUuid(p.id) && Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => ({ id: p.id, x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) }));
  const { error } = await s.supabase.rpc("set_family_layout", { p_space: space, p_layout: clean });
  if (error) return fail(dbError(error.message));
  return saved;
}

export async function saveStoryAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  const id = str(f, "id", 40);
  if (!isUuid(space) || (id && !isUuid(id))) return fail("not_found");
  const dates: Record<string, number | null> = {};
  for (const key of ["event_year", "event_month", "event_day"]) {
    const v = intOrNull(f, key);
    if (v === "bad") return fail("invalid_date");
    dates[key] = v;
  }
  const { error } = await s.supabase.rpc("save_family_story", {
    p_space: space,
    p_id: id || null,
    p: {
      kind: str(f, "kind", 10),
      title: str(f, "title", 200),
      body: str(f, "body", 20000),
      person_ids: f.getAll("person_ids").filter((v): v is string => typeof v === "string" && isUuid(v)),
      ...dates,
    },
  });
  if (error) return fail(dbError(error.message));
  const locale = localeOf(f);
  revalidatePath(spacePath(locale, space));
  redirect(`${spacePath(locale, space)}?notice=saved#threads`);
}

export async function deleteStoryAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const id = str(f, "id", 40);
  if (!isUuid(id)) return fail("not_found");
  const { data, error } = await s.supabase.rpc("delete_family_story", { p_story: id });
  if (error) return fail(dbError(error.message));
  await removeFiles(s.supabase, data);
  revalidatePath(spacePath(localeOf(f), str(f, "space", 40)));
  return saved;
}

const AUDIO: Record<string, { ext: string; type: string }> = {
  "audio/mpeg": { ext: "mp3", type: "audio/mpeg" },
  "audio/mp4": { ext: "m4a", type: "audio/mp4" },
  "audio/x-m4a": { ext: "m4a", type: "audio/mp4" },
  "audio/ogg": { ext: "ogg", type: "audio/ogg" },
  "audio/wav": { ext: "wav", type: "audio/wav" },
  "audio/x-wav": { ext: "wav", type: "audio/wav" },
  "audio/webm": { ext: "webm", type: "audio/webm" },
};
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/** True when the bytes look like the audio container they claim to be. */
function looksLikeAudio(bytes: Uint8Array, ext: string): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  switch (ext) {
    case "mp3":
      return ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    case "m4a":
      return ascii(4, 8) === "ftyp";
    case "ogg":
      return ascii(0, 4) === "OggS";
    case "wav":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE";
    case "webm":
      return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    default:
      return false;
  }
}

export async function uploadMediaAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const space = str(f, "space", 40);
  const story = str(f, "story", 40);
  if (!isUuid(space) || !isUuid(story)) return fail("target_not_found");
  if (f.get("original") !== "on") return fail("original_required");
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("invalid_file");

  const bytes = new Uint8Array(await file.arrayBuffer());
  let body: Uint8Array;
  let contentType: string;
  let ext: string;
  let kind: "image" | "audio";
  const audio = AUDIO[file.type];
  if (audio) {
    if (bytes.byteLength > MAX_AUDIO_BYTES || !looksLikeAudio(bytes, audio.ext)) return fail("invalid_file");
    [body, contentType, ext, kind] = [bytes, audio.type, audio.ext, "audio"];
  } else {
    const image = await processImageUpload(bytes); // re-encoded: EXIF and location are dropped
    if (!image) return fail("invalid_file");
    [body, contentType, ext, kind] = [image.data, image.contentType, "webp", "image"];
  }

  const key = `${space}/${randomUUID()}.${ext}`;
  const uploaded = await s.supabase.storage.from("family-media").upload(key, body, { contentType, upsert: false });
  if (uploaded.error) return fail("not_authorized");
  const { error } = await s.supabase.rpc("add_family_media", {
    p_space: space,
    p_key: key,
    p_kind: kind,
    p_caption: str(f, "caption", 500),
    p_person: null,
    p_story: story,
    p_original: true,
  });
  if (error) {
    await s.supabase.storage.from("family-media").remove([key]);
    return fail(dbError(error.message));
  }
  revalidatePath(spacePath(localeOf(f), space));
  return saved;
}

export async function deleteMediaAction(_prev: ActionState, f: FormData): Promise<ActionState> {
  const s = await session();
  if ("error" in s) return fail(s.error);
  const id = str(f, "id", 40);
  if (!isUuid(id)) return fail("not_found");
  const { data, error } = await s.supabase.rpc("delete_family_media", { p_media: id });
  if (error) return fail(dbError(error.message));
  await removeFiles(s.supabase, data);
  revalidatePath(spacePath(localeOf(f), str(f, "space", 40)));
  return saved;
}
