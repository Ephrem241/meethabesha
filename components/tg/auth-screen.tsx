"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { LogoMark } from "@/components/site/logo";
import { errorMessage } from "@/lib/errors";
import { useTelegram } from "./telegram-provider";
import { TgButton, TgInput, TgLabel, TgNotice } from "./ui";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z][a-z0-9_]{2,19}$/;
const normalizeUsername = (s: string) => s.trim().replace(/^@/, "").toLowerCase();

/**
 * Mini App authentication for Telegram users who haven't linked an account:
 * the existing email (or username) + password accounts (no Telegram-only accounts). After
 * sign-in the shell links this Telegram account using verified initData.
 * Sign-up takes an email, a username, or both (one is required), as on the website.
 */
export function TgAuthScreen() {
  const { t, haptic, webApp } = useTelegram();
  const { signIn } = useAuthActions();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  // Suggest the Telegram @handle when it fits our username rules.
  const [username, setUsername] = useState(() => {
    const handle = normalizeUsername(webApp?.initDataUnsafe.user?.username ?? "");
    return USERNAME_RE.test(handle) ? handle : "";
  });
  const [password, setPassword] = useState("");
  const [name, setName] = useState(webApp?.initDataUnsafe.user?.first_name ?? "");
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const em = email.trim().toLowerCase();
    const un = normalizeUsername(username);
    // Sign-in takes an email or a username (resolved on the server).
    if (mode === "signIn" && !em) return setError(t("tg.auth.emailOrUsername"));
    if (mode === "signUp") {
      if (!em && !un) return setError(t("tg.auth.needEmailOrUsername"));
      if (em && !EMAIL_RE.test(em)) return setError(t("tg.auth.invalidEmail"));
      if (un && !USERNAME_RE.test(un)) return setError(t("tg.auth.invalidUsername"));
      if (!adult) return setError(t("adult.required"));
    }
    setBusy(true);
    try {
      if (mode === "signIn") await signIn("password", { email: em, password, flow: "signIn" });
      else
        await signIn("password", {
          ...(em ? { email: em } : {}),
          ...(un ? { username: un } : {}),
          password,
          name: name.trim(),
          flow: "signUp",
          adult: "true",
        });
      haptic("success");
    } catch (err) {
      haptic("error");
      const msg = errorMessage(err);
      setError(mode === "signIn" && msg === "Something went wrong. Please try again." ? t("tg.auth.wrongCredentials") : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tg-safe-top mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-10">
      <LogoMark className="mx-auto size-12" />
      <h1 className="mt-6 text-center font-display text-3xl">{t("tg.auth.title")}</h1>
      <p className="mt-2 text-center text-sm leading-relaxed text-tg-muted">{t("tg.auth.subtitle")}</p>

      <div className="mt-7 grid grid-cols-2 rounded-full bg-tg-surface-2 p-1" role="tablist">
        {(["signIn", "signUp"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={mode === m ? "rounded-full bg-tg-surface py-2 text-sm font-medium text-tg-ink shadow-tg" : "py-2 text-sm text-tg-muted"}
          >
            {m === "signIn" ? t("tg.auth.signIn") : t("tg.auth.register")}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        {mode === "signUp" && (
          <div>
            <TgLabel htmlFor="tg-name">{t("tg.auth.name")}</TgLabel>
            <TgInput id="tg-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
          </div>
        )}
        {mode === "signIn" ? (
          <div>
            <TgLabel htmlFor="tg-email">{t("tg.auth.emailOrUsername")}</TgLabel>
            <TgInput id="tg-email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        ) : (
          <>
            <div>
              <TgLabel htmlFor="tg-username">{t("tg.auth.username")}</TgLabel>
              <TgInput id="tg-username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={21} value={username} onChange={(e) => setUsername(e.target.value)} />
              <p className="mt-1.5 text-xs text-tg-muted">{t("tg.auth.usernameHint")}</p>
            </div>
            <div>
              <TgLabel htmlFor="tg-email">{t("tg.auth.emailOptional")}</TgLabel>
              <TgInput id="tg-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <p className="mt-1.5 text-xs text-tg-muted">{t("tg.auth.emailOptionalHint")}</p>
            </div>
          </>
        )}
        <div>
          <TgLabel htmlFor="tg-password">{t("tg.auth.password")}</TgLabel>
          <TgInput
            id="tg-password"
            type="password"
            autoComplete={mode === "signIn" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {mode === "signUp" && <p className="mt-1.5 text-xs text-tg-muted">{t("tg.auth.passwordHint")}</p>}
        </div>
        {mode === "signUp" && (
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-tg-surface p-3.5 text-sm ring-1 ring-tg-line">
            <input type="checkbox" className="mt-0.5 size-4 accent-[#7a1f3d]" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            <span>{t("tg.auth.adult")}</span>
          </label>
        )}
        {error && <TgNotice tone="error">{error}</TgNotice>}
        <TgButton type="submit" size="lg" className="w-full" loading={busy}>
          {mode === "signIn" ? t("tg.auth.signIn") : t("tg.auth.register")}
        </TgButton>
      </form>
      <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-tg-muted">
        <ShieldCheck className="size-3.5 text-tg-success" aria-hidden /> {t("welcome.adultNotice")}
      </p>
    </div>
  );
}
