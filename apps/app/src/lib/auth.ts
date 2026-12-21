import { authClient } from "./auth-client"

export interface SessionUser {
  id: string
  name: string
  email: string
  role: "user" | "admin"
}

/**
 * Auth helpers using the Better Auth client. In a plain Vite SPA (no SSR,
 * no hydration), the client's proxy-based API works correctly — the
 * issues we hit in TanStack Start were SSR/hydration boundary problems
 * that don't exist here.
 */

export type SignInResult =
  { user: SessionUser; error?: undefined } | { user?: undefined; error: "EMAIL_NOT_VERIFIED" | "FAILED" }

/**
 * An unverified account with the right password gets EMAIL_NOT_VERIFIED, and
 * the API has already mailed a fresh verification link pointing at callbackURL.
 */
export async function signIn(email: string, password: string, callbackURL?: string): Promise<SignInResult> {
  const { data, error } = await authClient.signIn.email({ email, password, callbackURL })
  if (error?.code === "EMAIL_NOT_VERIFIED") return { error: "EMAIL_NOT_VERIFIED" }
  if (error || !data) return { error: "FAILED" }
  return { user: data.user as unknown as SessionUser }
}

export async function signOut(): Promise<void> {
  await authClient.signOut()
  if (typeof window !== "undefined") {
    window.location.href = "/"
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const { data, error } = await authClient.getSession()
  if (error || !data) return null
  return (data.user ?? null) as unknown as SessionUser | null
}

/** Where the sign-up verification link sends the learner: the login page,
 *  which then confirms the address was verified (DRIVE Reviu 3, item 1).
 *  Without a callbackURL Better Auth lands them on "/" with no word at all. */
export function verificationCallbackURL(): string {
  return `${window.location.origin}/login?verified=1`
}

export async function signUp(name: string, email: string, password: string): Promise<boolean> {
  const { error } = await authClient.signUp.email({ name, email, password, callbackURL: verificationCallbackURL() })
  return !error
}

/**
 * "Masuk dengan Google" (DRIVE Reviu 3, item 1). On success the browser
 * leaves for Google and comes back to the dashboard; a failure on Google's
 * side (cancelled consent, bad client) lands on /login?oauth=google&error=…
 * Resolves only when the redirect never started: UNAVAILABLE when the
 * server has no GOOGLE_CLIENT_ID, FAILED for anything else.
 */
export async function signInWithGoogle(): Promise<"UNAVAILABLE" | "FAILED" | null> {
  const origin = window.location.origin
  const { error } = await authClient.signIn.social({
    provider: "google",
    callbackURL: `${origin}/dashboard`,
    errorCallbackURL: `${origin}/login?oauth=google`,
  })
  if (!error) return null
  return error.code === "PROVIDER_NOT_FOUND" ? "UNAVAILABLE" : "FAILED"
}
