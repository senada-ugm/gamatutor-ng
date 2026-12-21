import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { useRef, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"

import { AuthPage } from "@/components/composed/_shared/auth-page"
import { DevModeBar } from "@/components/composed/auth/dev-mode-bar"
import { signIn, signInWithGoogle } from "@/lib/auth"
import { syncPendingDoctorProfile } from "@/lib/pending-profile"

const GOOGLE_FAILED =
  "Masuk dengan Google tidak berhasil. Silakan coba lagi, atau masuk dengan email dan kata sandi Anda."
const GOOGLE_UNAVAILABLE =
  "Masuk dengan Google belum tersedia saat ini. Silakan masuk dengan email dan kata sandi Anda."

/** What the learner is told on arrival. The email-verification link
 *  lands with ?verified=1, plus Better Auth's ?error=<CODE> when the token
 *  fails (an expired or lost link is recoverable: signing in re-sends a
 *  fresh one). A failed Google sign-in lands with ?oauth=google&error=… */
function arrivalNotice(search: {
  verified?: boolean
  oauth?: "google"
  error?: string
}): { tone: "success" | "warning"; text: string } | null {
  if (search.oauth === "google" && search.error) {
    return { tone: "warning", text: GOOGLE_FAILED }
  }
  if (search.error === "TOKEN_EXPIRED") {
    return {
      tone: "warning",
      text: "Tautan verifikasi sudah kedaluwarsa. Masuk dengan email dan kata sandi Anda di bawah; kami akan mengirim tautan verifikasi yang baru ke email Anda.",
    }
  }
  if (search.error) {
    return {
      tone: "warning",
      text: "Tautan verifikasi tidak valid. Masuk dengan email dan kata sandi Anda di bawah; jika email Anda belum terverifikasi, kami akan mengirim tautan yang baru.",
    }
  }
  if (search.verified) {
    return { tone: "success", text: "Email Anda berhasil diverifikasi. Silakan masuk untuk memulai pelatihan." }
  }
  return null
}

/** Google's "G" mark, as its sign-in branding guidelines ask for. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-4">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

const NOTICE_TONE = {
  success: "border-emerald-300 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  warning: "border-amber-300 bg-amber-500/10 text-amber-800 dark:text-amber-300",
} as const

export function LoginPage() {
  const navigate = useNavigate()
  const search = useSearch({ from: "/login" })
  const notice = arrivalNotice(search)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleGoogle() {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      // On success the browser is already on its way to Google.
      const failure = await signInWithGoogle()
      if (failure) {
        setError(failure === "UNAVAILABLE" ? GOOGLE_UNAVAILABLE : GOOGLE_FAILED)
        setSubmitting(false)
      }
    } catch {
      setError(GOOGLE_FAILED)
      setSubmitting(false)
    }
  }

  async function handleSignIn(overrideEmail?: string, overridePassword?: string) {
    if (submitting) return
    const email = overrideEmail ?? emailRef.current?.value?.trim() ?? ""
    const password = overridePassword ?? passwordRef.current?.value ?? ""
    if (emailRef.current && overrideEmail) emailRef.current.value = overrideEmail
    if (passwordRef.current && overridePassword) passwordRef.current.value = overridePassword

    if (!email || !password) {
      setError("Please enter your email and password")
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const { user, error: signInError } = await signIn(email, password, `${window.location.origin}/dashboard`)
      if (signInError === "EMAIL_NOT_VERIFIED") {
        setError(
          `Email Anda belum diverifikasi. Kami baru saja mengirim ulang tautan verifikasi ke ${email} — buka tautan itu (periksa juga folder spam), lalu Anda akan langsung masuk.`
        )
        return
      }
      if (!user) {
        setError("Invalid email or password")
        return
      }

      // Registration's clinical fields sync on first session — a failure
      // keeps the staged copy and retries at the next sync point (the
      // dashboard mount also retries, covering the email-verification
      // auto-sign-in path that never passes through this page).
      if (user.id) await syncPendingDoctorProfile(user.id)

      navigate({ to: "/dashboard" })
    } catch {
      setError("A network error occurred. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthPage title="Masuk" description="Masuk ke platform untuk melanjutkan pelatihan klinis Anda.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void handleSignIn()
        }}
        className="flex flex-col gap-6"
      >
        <FieldGroup>
          {error ? (
            <FieldDescription role="alert" className="text-destructive">
              {error}
            </FieldDescription>
          ) : notice ? (
            <p
              role="status"
              className={`rounded-md border px-3 py-2 text-sm leading-relaxed ${NOTICE_TONE[notice.tone]}`}
            >
              {notice.text}
            </p>
          ) : null}
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input ref={emailRef} id="email" type="email" autoComplete="email" required />
          </Field>
          <Field>
            <div className="flex items-center">
              <FieldLabel htmlFor="password">Kata Sandi</FieldLabel>
              <Link to="/forgot-password" className="ms-auto text-sm underline-offset-4 hover:underline">
                Lupa kata sandi?
              </Link>
            </div>
            <Input ref={passwordRef} id="password" type="password" autoComplete="current-password" required />
          </Field>
          <Field>
            <Button type="submit" disabled={submitting} className="w-full bg-[#173a5e] text-white hover:bg-[#132d47]">
              {submitting ? "Memproses…" : "Masuk"}
            </Button>
          </Field>
          <FieldSeparator>atau</FieldSeparator>
          <Field>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => void handleGoogle()}
              className="w-full"
            >
              <GoogleMark />
              Masuk dengan Google
            </Button>
          </Field>
          <DevModeBar
            onSelectAccount={(email, password) => {
              void handleSignIn(email, password)
            }}
            submitting={submitting}
          />
          <FieldDescription className="text-center text-xs">
            Belum punya akun?{" "}
            <Link to="/register" className="font-semibold text-primary underline underline-offset-4">
              Daftar sebagai peserta
            </Link>
          </FieldDescription>
        </FieldGroup>
      </form>
    </AuthPage>
  )
}
