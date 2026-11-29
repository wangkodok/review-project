import "server-only";

import type { JWT } from "next-auth/jwt";
import type { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "../supabase/server";
import type { AuthProvider } from "./externalIdentity";

const NEXT_AUTH_SESSION_COOKIE_PATTERN =
  /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/;
const NEXT_AUTH_SESSION_COOKIE_NAMES = [
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
] as const;

export function hasIncomingAuthSessionCookie(cookieHeader: string | null) {
  return cookieHeader?.split(";").some((part) => {
    const separator = part.indexOf("=");
    const name = (separator < 0 ? part : part.slice(0, separator)).trim();
    // Next.js accepts bare names; NextAuth treats session-prefixed names as potential chunks.
    return NEXT_AUTH_SESSION_COOKIE_NAMES.some((prefix) => name.startsWith(prefix));
  }) ?? false;
}

type AuthAccountRow = {
  user_id: string;
  provider_account_id: string;
};

type WithdrawalAuthAccountRow = AuthAccountRow & {
  provider_email?: string | null;
};

export async function getActiveExternalAuthAccount({
  userId,
  provider,
}: {
  userId: string;
  provider: AuthProvider;
}) {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase
    .from("auth_accounts")
    .select("user_id,provider_account_id")
    .eq("user_id", userId)
    .eq("provider", provider)
    .maybeSingle<AuthAccountRow>();

  if (error) {
    throw new Error("AUTH_ACCOUNT_LOOKUP_FAILED");
  }

  if (!data) {
    return null;
  }

  return {
    userId: data.user_id,
    provider,
    providerAccountId: data.provider_account_id,
  };
}

export async function getWithdrawalExternalAuthAccount({
  userId,
  provider,
}: {
  userId: string;
  provider: AuthProvider;
}) {
  const supabase = createSupabaseServerClient();
  const selectedColumns =
    provider === "google"
      ? "user_id,provider_account_id,provider_email"
      : "user_id,provider_account_id";
  const { data, error } = await supabase
    .from("auth_accounts")
    .select(selectedColumns)
    .eq("user_id", userId)
    .eq("provider", provider)
    .maybeSingle<WithdrawalAuthAccountRow>();

  if (error) {
    throw new Error("AUTH_ACCOUNT_LOOKUP_FAILED");
  }

  if (!data) {
    return null;
  }

  return {
    userId: data.user_id,
    provider,
    providerAccountId: data.provider_account_id,
    providerEmail: provider === "google" ? (data.provider_email ?? null) : null,
  };
}

export async function hasActiveExternalAuthAccount({
  userId,
  provider,
}: {
  userId: string;
  provider: AuthProvider;
}) {
  const account = await getActiveExternalAuthAccount({ userId, provider });

  return Boolean(account);
}

export async function getKakaoEmailConsentRequired(userId: string) {
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase
    .from("auth_accounts")
    .select("user_id")
    .eq("user_id", userId)
    .eq("provider", "kakao")
    .is("provider_email", null)
    .maybeSingle<{ user_id: string }>();

  if (error) {
    throw new Error("AUTH_ACCOUNT_LOOKUP_FAILED");
  }

  return Boolean(data);
}

export function invalidateAuthToken(token: JWT) {
  delete token.userId;
  delete token.nickname;
  delete token.anonymousId;
  delete token.authenticatedAt;
  delete token.authProvider;
  delete token.kakaoEmailConsentRequired;
  delete token.name;
  delete token.email;
  delete token.picture;
  delete token.sub;
  delete token.authValidationUnavailable;
  token.authSessionInvalidated = true;
}

export function expireCurrentAuthSessionCookies(
  request: NextRequest,
  response: NextResponse,
) {
  const cookieNames = new Set<string>(NEXT_AUTH_SESSION_COOKIE_NAMES);

  for (const cookie of request.cookies.getAll()) {
    if (NEXT_AUTH_SESSION_COOKIE_PATTERN.test(cookie.name)) {
      cookieNames.add(cookie.name);
    }
  }

  for (const name of cookieNames) {
    response.cookies.set({
      name,
      value: "",
      httpOnly: true,
      sameSite: "lax",
      secure: name.startsWith("__Secure-"),
      path: "/",
      expires: new Date(0),
      maxAge: 0,
    });
  }
}
