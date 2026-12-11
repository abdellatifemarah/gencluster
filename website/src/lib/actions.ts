"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getRepository } from "@/lib/data";
import { isBackendConfigured, siteUrl } from "@/lib/env";
import { processImageUpload } from "@/lib/media";
import { allowRequest } from "@/lib/rate-limit";
import { getSessionUser, getSupabase, isModeratorRole } from "@/lib/supabase/server";
import { isEmail, isSlug, isUuid, parseSubmissionForm } from "@/lib/validation";

/** Result shown by <ActionForm>. `error` is a key of the dictionary's `errors` section. */
export type ActionState = { ok: boolean; error?: string; message?: string; data?: string } | null;

const fail = (error: string): ActionState => ({ ok: false, error });
const str = (f: FormData, name: string, max = 2000): string => {
  const v = f.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
};
const localeOf = (f: FormData): Locale => {
  const v = str(f, "lang", 5);
  return isLocale(v) ? v : defaultLocale;
};

/** Database functions raise short codes such as `not_authorized`; anything else is generic. */
function dbError(message: string | undefined): string {
  const code = message?.trim() ?? "";
  return /^[a-z_]{3,40}$/.test(code) ? code : "generic";
}

async function requestOrigin(): Promise<string> {
  if (siteUrl) return siteUrl.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function signInAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = localeOf(formData);
  if (!isBackendConfigured()) return fail("backend_not_configured");
  const email = str(formData, "email", 254).toLowerCase();
  if (!isEmail(email)) return fail("invalid_email");

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowRequest(`signin:${ip}`, 30, 10 * 60_000) || !allowRequest(`signin:${email}`, 10, 10 * 60_000)) {
    return fail("rate_limited");
  }

  const supabase = await getSupabase();
  if (!supabase) return fail("backend_not_configured");
  const next = `/${locale}/account`;
  const op = str(formData, "op", 10);

  if (op === "link") {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${await requestOrigin()}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (error?.status === 429) return fail("rate_limited");
    // Any other outcome gets the same answer, so the form never reveals which addresses exist.
    return { ok: true, message: "sent" };
  }

  // Passwords are not trimmed: spaces can be part of one.
  const raw = formData.get("password");
  const password = typeof raw === "string" ? raw : "";
  if (op === "signup") {
    if (password.length < 8 || password.length > 72) return fail("weak_password");
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${await requestOrigin()}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error?.status === 429) return fail("rate_limited");
    if (error?.code === "weak_password") return fail("weak_password");
    if (error?.code === "user_already_exists") return fail("account_exists");
    if (error) return fail("generic");
    // No session means the project asks new users to confirm their address first.
    if (!data.session) return { ok: true, message: "confirm" };
  } else {
    if (!password) return fail("invalid_credentials");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error?.status === 429) return fail("rate_limited");
    if (error) return fail(error.code === "email_not_confirmed" ? "email_not_confirmed" : "invalid_credentials");
  }
  revalidatePath("/", "layout");
  redirect(next);
}

export async function signOutAction(formData: FormData): Promise<void> {
  const locale = localeOf(formData);
  const supabase = await getSupabase();
  if (supabase) await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(`/${locale}`);
}

export async function saveSubmissionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = localeOf(formData);
  if (!isBackendConfigured()) return fail("backend_not_configured");
  const user = await getSessionUser();
  const supabase = await getSupabase();
  if (!user || !supabase) return fail("not_authenticated");

  const parsed = parseSubmissionForm(formData);
  if (!parsed.ok) return fail(parsed.error);
  const payload = { ...parsed.payload };

  // Contributors refer to pages by their public slug; only published pages resolve.
  const repo = getRepository();
  let targetId: string | null = null;
  if (parsed.targetSlug) {
    const target = await repo.getBySlug(parsed.targetSlug, locale);
    if (!target) return fail("target_not_found");
    targetId = target.id;
    payload.target_slug = target.slug;
  }
  if (parsed.otherSlug) {
    const other = await repo.getBySlug(parsed.otherSlug, locale);
    if (!other) return fail("target_not_found");
    payload.other_profile_id = other.id;
    payload.other_slug = other.slug;
  }

  if (parsed.kind === "profile") {
    const file = formData.get("photo");
    const keptKey = str(formData, "photo_key", 200);
    const alt = str(formData, "photo_alt", 500);
    if (file instanceof File && file.size > 0) {
      const processed = await processImageUpload(new Uint8Array(await file.arrayBuffer()));
      if (!processed) return fail("invalid_file");
      const key = `${user.id}/${randomUUID()}.webp`;
      const { error } = await supabase.storage
        .from("submission-uploads")
        .upload(key, processed.data, { contentType: processed.contentType, upsert: false });
      if (error) return fail("generic");
      payload.media = [{ key, alt, rights: "Declared by contributor" }];
    } else if (keptKey.startsWith(`${user.id}/`) && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/.test(keptKey)) {
      // Keeps a previously uploaded file; the key must sit in the caller's own folder.
      payload.media = [{ key: keptKey, alt, rights: "Declared by contributor" }];
    }
  }

  const saved = await supabase.rpc("save_draft", {
    p_id: parsed.id,
    p_kind: parsed.kind,
    p_target: targetId,
    p_payload: payload,
    p_rights: parsed.rights,
  });
  if (saved.error) return fail(dbError(saved.error.message));

  if (parsed.intent === "submit") {
    const sent = await supabase.rpc("submit_submission", { p_id: saved.data });
    if (sent.error) return fail(dbError(sent.error.message));
  }
  revalidatePath(`/${locale}/account`);
  redirect(`/${locale}/account?notice=${parsed.intent === "submit" ? "sent" : "saved"}`);
}

export async function deleteDraftAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = localeOf(formData);
  const supabase = await getSupabase();
  if (!supabase) return fail("backend_not_configured");
  const id = str(formData, "id", 40);
  if (!isUuid(id)) return fail("not_found");
  const { error } = await supabase.rpc("delete_draft", { p_id: id });
  if (error) return fail(dbError(error.message));
  revalidatePath(`/${locale}/account`);
  redirect(`/${locale}/account`);
}

/**
 * All moderator operations. The role is checked here for a clear message and again,
 * authoritatively, inside each database function.
 */
export async function moderateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const locale = localeOf(formData);
  if (!isBackendConfigured()) return fail("backend_not_configured");
  const user = await getSessionUser();
  const supabase = await getSupabase();
  if (!user || !supabase) return fail("not_authenticated");
  if (!isModeratorRole(user.role)) return fail("not_authorized");

  const op = str(formData, "op", 40);
  const id = str(formData, "id", 40);
  if (!isUuid(id)) return fail("not_found");
  const message = str(formData, "message", 2000);
  let result: { error: { message: string } | null };

  switch (op) {
    case "approve_profile": {
      const slug = str(formData, "slug", 120).toLowerCase();
      if (!isSlug(slug)) return fail("invalid_slug");
      result = await supabase.rpc("moderate_approve_profile", { p_id: id, p_slug: slug, p_publish: true });
      break;
    }
    case "approve_correction":
      result = await supabase.rpc("moderate_approve_correction", { p_id: id });
      break;
    case "approve_relationship":
      result = await supabase.rpc("moderate_approve_relationship", { p_id: id });
      break;
    case "revise":
      result = await supabase.rpc("moderate_request_revision", { p_id: id, p_message: message });
      break;
    case "reject":
      result = await supabase.rpc("moderate_reject", { p_id: id, p_message: message });
      break;
    case "note":
      if (!message) return fail("message_required");
      result = await supabase.rpc("add_submission_note", { p_id: id, p_note: message });
      break;
    case "publish":
    case "unpublish":
      result = await supabase.rpc("set_profile_status", {
        p_profile: id,
        p_status: op === "publish" ? "published" : "unpublished",
      });
      break;
    case "duplicate": {
      const slug = str(formData, "duplicate_slug", 120).toLowerCase();
      let duplicateOf: string | null = null;
      if (slug) {
        const { data } = await supabase.from("profiles").select("id").eq("slug", slug).maybeSingle();
        if (!data) return fail("target_not_found");
        duplicateOf = data.id as string;
      }
      result = await supabase.rpc("flag_duplicate", { p_profile: id, p_duplicate_of: duplicateOf });
      break;
    }
    case "relationship_revoke":
    case "relationship_restore":
      result = await supabase.rpc("set_relationship_status", {
        p_relationship: id,
        p_status: op === "relationship_restore" ? "approved" : "rejected",
      });
      break;
    case "media_reject":
      result = await supabase.rpc("set_media_status", { p_media: id, p_status: "rejected", p_public_key: null });
      break;
    case "media_approve": {
      // Copy the private upload into the public bucket, re-encoding once more so the
      // published file is guaranteed to carry no metadata.
      const { data: media } = await supabase.from("media").select("profile_id, storage_key").eq("id", id).maybeSingle();
      if (!media) return fail("not_found");
      const download = await supabase.storage.from("submission-uploads").download(media.storage_key as string);
      if (download.error || !download.data) return fail("not_found");
      const processed = await processImageUpload(new Uint8Array(await download.data.arrayBuffer()));
      if (!processed) return fail("invalid_file");
      const publicKey = `${media.profile_id}/${randomUUID()}.webp`;
      const upload = await supabase.storage
        .from("public-media")
        .upload(publicKey, processed.data, { contentType: processed.contentType, upsert: false });
      if (upload.error) return fail("generic");
      result = await supabase.rpc("set_media_status", { p_media: id, p_status: "approved", p_public_key: publicKey });
      break;
    }
    default:
      return fail("invalid_payload");
  }

  if (result.error) return fail(dbError(result.error.message));
  revalidatePath("/", "layout");
  redirect(`/${locale}/admin`);
}
