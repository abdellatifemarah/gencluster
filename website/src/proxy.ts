import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { isBackendConfigured, supabaseAnonKey, supabaseUrl } from "@/lib/env";

/**
 * Locale strategy: every page lives under /uk/... or /en/.... A URL without a locale
 * is redirected to the visitor's last chosen language (cookie), else Ukrainian.
 * When Supabase is configured this also refreshes the session cookie.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1];

  if (!isLocale(first)) {
    const saved = request.cookies.get(LOCALE_COOKIE)?.value;
    const url = request.nextUrl.clone();
    // Links from the retired Russian version land on the same Ukrainian page.
    const rest = first === "ru" ? pathname.slice(3) || "/" : pathname;
    url.pathname = `/${isLocale(saved) ? saved : defaultLocale}${rest === "/" ? "" : rest}`;
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  if (isBackendConfigured()) {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
        },
      },
    });
    await supabase.auth.getUser();
  }

  if (request.cookies.get(LOCALE_COOKIE)?.value !== first) {
    response.cookies.set(LOCALE_COOKIE, first, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
  return response;
}

export const config = {
  // Pages only: skip Next internals, the auth callback and anything with a file extension.
  matcher: ["/((?!_next/|auth/|.*\\.[a-zA-Z0-9]+$).*)"],
};
