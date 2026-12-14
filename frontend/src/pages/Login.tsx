/**
 * Login page — enterprise auth entry.
 * Path: frontend/src/components/pages/login.tsx
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ShieldCheck,
  Loader2,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  Lock,
  Mail,
  ArrowRight,
  Building2,
  KeyRound,
  CheckCircle2,
  Wifi,
  WifiOff,
  Shield,
} from "lucide-react";
import {
  storageSet,
  storageGet,
  storageRemove,
} from "../utils/storage";
import { STORAGE_KEYS } from "../utils/constants";
import { validateEmail, required } from "../utils/validation";
import { apiClient, getApiErrorMessage } from "../services/api";
import { ThemeToggle } from "../Common/ThemeToggle";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LoginPageProps {
  /** Called after successful login with access token (if any). */
  onLoginSuccess?: (token?: string) => void;
  /** Optional redirect path after login (for router shells). */
  redirectTo?: string;
  /** Branding */
  title?: string;
  subtitle?: string;
  /** Show SSO provider buttons (UI only unless handlers provided). */
  showSso?: boolean;
  onSso?: (provider: "azure" | "okta" | "google") => void;
  /** Optional support / help link */
  supportHref?: string;
}

type FormState = {
  email: string;
  password: string;
  remember: boolean;
  otp: string;
};

type AuthStep = "credentials" | "mfa";

const LAST_EMAIL_KEY = "doc_intel_last_email";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function LoginPage({
  onLoginSuccess,
  redirectTo = "/",
  title = "Doc Intelligence",
  subtitle = "Sign in to your workspace",
  showSso = true,
  onSso,
  supportHref,
}: LoginPageProps) {
  const [form, setForm] = useState<FormState>({
    email: "",
    password: "",
    remember: true,
    otp: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [apiReachable, setApiReachable] = useState<boolean | null>(null);
  const [step, setStep] = useState<AuthStep>("credentials");
  const [mfaHint, setMfaHint] = useState<string | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [shake, setShake] = useState(false);

  const passwordRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);

  // Health probe
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await apiClient.health({ timeoutMs: 6_000, skipAuth: true });
        if (!cancelled) setApiReachable(true);
      } catch {
        if (!cancelled) setApiReachable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Restore last email
  useEffect(() => {
    try {
      const saved =
        storageGet(LAST_EMAIL_KEY, "local") ||
        storageGet(LAST_EMAIL_KEY, "session");
      if (saved) {
        setForm((f) => ({ ...f, email: saved }));
      }
    } catch {
      /* ignore */
    }
  }, []);

  // Focus password when email prefilled
  useEffect(() => {
    if (form.email && passwordRef.current && step === "credentials") {
      passwordRef.current.focus();
    }
  }, [form.email, step]);

  useEffect(() => {
    if (step === "mfa") {
      otpRef.current?.focus();
    }
  }, [step]);

  const validateCredentials = useCallback((): boolean => {
    const next: Record<string, string> = {};
    const emailRes = validateEmail(form.email, "email");
    if (!emailRes.ok) next.email = emailRes.message ?? "Invalid email";
    const passRes = required(form.password, "password");
    if (!passRes.ok) next.password = passRes.message ?? "Password required";
    else if (form.password.length < 6) {
      next.password = "Password must be at least 6 characters.";
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }, [form.email, form.password]);

  const validateMfa = useCallback((): boolean => {
    const next: Record<string, string> = {};
    if (!form.otp.trim() || form.otp.trim().length < 4) {
      next.otp = "Enter the verification code from your authenticator.";
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }, [form.otp]);

  const persistSession = (
    token: string,
    refresh?: string,
    remember?: boolean
  ) => {
    const area = remember ? "local" : "session";
    storageSet(STORAGE_KEYS.ACCESS_TOKEN, token, area);
    storageRemove(STORAGE_KEYS.ACCESS_TOKEN, remember ? "session" : "local");
    if (refresh) {
      storageSet(STORAGE_KEYS.REFRESH_TOKEN, refresh, area);
      storageRemove(STORAGE_KEYS.REFRESH_TOKEN, remember ? "session" : "local");
    }
    if (form.email.trim()) {
      storageSet(LAST_EMAIL_KEY, form.email.trim(), "local");
    }
  };

  const finishLogin = (token: string) => {
    onLoginSuccess?.(token || "session");
    if (typeof window !== "undefined" && redirectTo && !onLoginSuccess) {
      window.location.assign(redirectTo);
    }
  };

  const submitCredentials = async () => {
    setError(null);
    if (!validateCredentials()) {
      setShake(true);
      window.setTimeout(() => setShake(false), 400);
      return;
    }

    setBusy(true);
    try {
      const res = await apiClient.post<{
        access_token?: string;
        token?: string;
        refresh_token?: string;
        mfa_required?: boolean;
        mfa_token?: string;
        detail?: string;
        message?: string;
      }>(
        "/api/v1/auth/login",
        {
          email: form.email.trim(),
          password: form.password,
        },
        { skipAuth: true, noRetry: true }
      );

      if (res.mfa_required) {
        setStep("mfa");
        setMfaHint(
          res.message ||
            res.detail ||
            "Enter the code from your authenticator app."
        );
        setBusy(false);
        return;
      }

      const token = res.access_token || res.token || "";
      if (token) {
        persistSession(token, res.refresh_token, form.remember);
      }
      finishLogin(token || "session");
    } catch (err) {
      setError(getApiErrorMessage(err));
      setShake(true);
      window.setTimeout(() => setShake(false), 400);
    } finally {
      setBusy(false);
    }
  };

  const submitMfa = async () => {
    setError(null);
    if (!validateMfa()) return;

    setBusy(true);
    try {
      const res = await apiClient.post<{
        access_token?: string;
        token?: string;
        refresh_token?: string;
      }>(
        "/api/v1/auth/mfa/verify",
        {
          email: form.email.trim(),
          code: form.otp.trim(),
        },
        { skipAuth: true, noRetry: true }
      );

      const token = res.access_token || res.token || "";
      if (token) {
        persistSession(token, res.refresh_token, form.remember);
      }
      finishLogin(token || "session");
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === "mfa") {
      await submitMfa();
    } else {
      await submitCredentials();
    }
  };

  const onPasswordKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setCapsLock(e.getModifierState?.("CapsLock") ?? false);
  };

  const features = [
    {
      icon: <Shield className="h-4 w-4 text-sky-400" />,
      label: "Enterprise security",
      desc: "JWT sessions, optional MFA, SSO-ready",
    },
    {
      icon: <Building2 className="h-4 w-4 text-sky-400" />,
      label: "Document intelligence",
      desc: "Search, cite, and govern your knowledge base",
    },
    {
      icon: <KeyRound className="h-4 w-4 text-sky-400" />,
      label: "Role-based access",
      desc: "Admin, analyst, and viewer workspaces",
    },
  ];

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 px-4 py-12 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Ambient background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        aria-hidden
      >
        <div className="absolute -left-32 top-0 h-96 w-96 rounded-full bg-sky-500/15 blur-3xl dark:bg-sky-600/20" />
        <div className="absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-indigo-500/10 blur-3xl dark:bg-indigo-600/15" />
      </div>

      {/* Theme toggle */}
      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle compact className="shadow-sm" />
      </div>

      <div className="relative grid w-full max-w-5xl gap-10 lg:grid-cols-2 lg:items-center">
        {/* Left brand panel */}
        <div className="hidden space-y-8 lg:block">
          <div>
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-600 shadow-lg shadow-sky-500/30">
              <ShieldCheck className="h-8 w-8 text-white" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h1>
            <p className="mt-2 max-w-sm text-base text-slate-400">{subtitle}</p>
          </div>

          <ul className="space-y-4">
            {features.map((f) => (
              <li key={f.label} className="flex gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80">
                  {f.icon}
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {f.label}
                  </div>
                  <div className="text-xs text-slate-500">{f.desc}</div>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-2 text-xs text-slate-500">
                        {apiReachable === true ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-300/90">API online</span>
              </>
            ) : apiReachable === false ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-amber-300/90">API unreachable</span>
              </>
            ) : (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />
                <span>Checking API…</span>
              </>
            )}
          </div>
        </div>

        {/* Auth card */}
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 text-center lg:hidden">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-600 shadow-lg shadow-sky-500/30">
              <ShieldCheck className="h-8 w-8 text-white" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h1>
            <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
          </div>

          <div
            className={`rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-xl backdrop-blur transition dark:border-slate-800 dark:bg-slate-900/80 ${
              shake ? "animate-[shake_0.35s_ease-in-out]" : ""
            }`}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                {step === "mfa" ? "Two-factor authentication" : "Sign in"}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
                {apiReachable === true ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                ) : apiReachable === false ? (
                  <AlertCircle className="h-3 w-3 text-amber-400" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                {apiReachable === true
                  ? "Connected"
                  : apiReachable === false
                    ? "Offline"
                    : "…"}
              </span>
            </div>

            {apiReachable === false ? (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  API is unreachable. Check{" "}
                  <code className="rounded bg-black/30 px-1 text-xs">
                    VITE_API_URL
                  </code>{" "}
                  and network access.
                </span>
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-100"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            ) : null}

            {step === "mfa" && mfaHint ? (
              <div className="mb-4 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-sm text-sky-100">
                {mfaHint}
              </div>
            ) : null}

            <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
              {step === "credentials" ? (
                <>
                  <div>
                    <label
                      htmlFor="login-email"
                      className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
                    >
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="username"
                        value={form.email}
                        onChange={(e) => {
                          setFieldErrors((fe) => {
                            const n = { ...fe };
                            delete n.email;
                            return n;
                          });
                          setForm((f) => ({ ...f, email: e.target.value }));
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                        placeholder="you@company.com"
                        disabled={busy}
                      />
                    </div>
                    {fieldErrors.email ? (
                      <p className="mt-1 text-xs text-rose-400">
                        {fieldErrors.email}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                      <input
                        ref={passwordRef}
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={form.password}
                        onChange={(e) => {
                          setFieldErrors((fe) => {
                            const n = { ...fe };
                            delete n.password;
                            return n;
                          });
                          setForm((f) => ({ ...f, password: e.target.value }));
                        }}
                        onKeyUp={onPasswordKey}
                        onKeyDown={onPasswordKey}
                        className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                        placeholder="••••••••"
                        disabled={busy}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-2 rounded-md p-1 text-slate-500 hover:text-slate-300"
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {capsLock ? (
                      <p className="mt-1 text-xs text-amber-400">
                        Caps Lock is on
                      </p>
                    ) : null}
                    {fieldErrors.password ? (
                      <p className="mt-1 text-xs text-rose-400">
                        {fieldErrors.password}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-400">
                      <input
                        type="checkbox"
                        checked={form.remember}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            remember: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-400 bg-white text-sky-500 focus:ring-sky-500 dark:border-slate-600 dark:bg-slate-900"
                      />
                      Remember me
                    </label>
                    <button
                      type="button"
                      className="text-sky-400 hover:text-sky-300"
                      onClick={() =>
                        setError(
                          "Contact your administrator to reset your password."
                        )
                      }
                    >
                      Forgot password?
                    </button>
                  </div>
                </>
              ) : (
                <div>
                  <label
                    htmlFor="login-otp"
                    className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
                  >
                    Verification code
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                    <input
                      ref={otpRef}
                      id="login-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={form.otp}
                      onChange={(e) => {
                        setFieldErrors((fe) => {
                          const n = { ...fe };
                          delete n.otp;
                          return n;
                        });
                        setForm((f) => ({
                          ...f,
                          otp: e.target.value.replace(/\s/g, ""),
                        }));
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 font-mono text-sm tracking-widest text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                      placeholder="000000"
                      disabled={busy}
                      maxLength={12}
                    />
                  </div>
                  {fieldErrors.otp ? (
                    <p className="mt-1 text-xs text-rose-400">{fieldErrors.otp}</p>
                  ) : null}
                  <button
                    type="button"
                    className="mt-2 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    onClick={() => {
                      setStep("credentials");
                      setForm((f) => ({ ...f, otp: "" }));
                      setError(null);
                      setMfaHint(null);
                    }}
                  >
                    ← Back to password
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/20 transition hover:bg-sky-500 disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : step === "mfa" ? (
                  <KeyRound className="h-4 w-4" />
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
                {busy
                  ? "Please wait…"
                  : step === "mfa"
                    ? "Verify and continue"
                    : "Sign in"}
                {!busy ? <ArrowRight className="h-4 w-4" /> : null}
              </button>
            </form>

            {showSso && step === "credentials" ? (
              <div className="mt-6">
                <div className="relative mb-4 text-center text-[11px] uppercase tracking-wide text-slate-500">
                  <span className="relative z-10 bg-white px-2 dark:bg-slate-900/80">
                    Or continue with
                  </span>
                  <div className="absolute left-0 right-0 top-1/2 border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["azure", "Azure AD"],
                      ["okta", "Okta"],
                      ["google", "Google"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (onSso) onSso(id);
                        else
                          setError(
                            `${label} SSO is not configured in this environment.`
                          );
                      }}
                      className="rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-900"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-500">
            Protected by enterprise SSO-ready auth · JWT sessions
            {supportHref ? (
              <>
                {" · "}
                <a
                  href={supportHref}
                  className="text-sky-400 hover:text-sky-300"
                >
                  Get help
                </a>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-6px); }
          75% { transform: translateX(6px); }
        }
      `}</style>
    </div>
  );
}

export default LoginPage;
