import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale } from "@/i18n/config";
import { getSupabase } from "@/lib/supabase/server";

/** Completes the emailed sign-in link, then sends the visitor to a same-site page. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const requested = url.searchParams.get("next") ?? "";
  // Only local paths under a locale are allowed as a destination (no open redirect).
  const next = /^\/(uk|ru)(\/[a-z0-9\-/]*)?$/.test(requested) ? requested : `/${defaultLocale}/account`;
  const failure = new URL(`/${next.split("/")[1]}/sign-in?error=1`, url.origin);

  const supabase = await getSupabase();
  if (!supabase) return NextResponse.redirect(failure);

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(failure);
  } else if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
    if (error) return NextResponse.redirect(failure);
  } else {
    return NextResponse.redirect(failure);
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
