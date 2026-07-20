"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/components/locale-provider";

type GitHubUser = { id: string; githubId: string; login: string; displayName: string; avatarUrl: string };

export function AuthNav() {
  const { t } = useLocale();
  const [user, setUser] = useState<GitHubUser | null>();
  const [busy, setBusy] = useState(false);
  const [logoutError, setLogoutError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) return null;
        if (!response.ok) throw new Error(`AUTH_ME_${response.status}`);
        const payload = await response.json() as GitHubUser | { user?: GitHubUser | null };
        return "id" in payload ? payload : payload.user ?? null;
      })
      .then(setUser)
      .catch((error: unknown) => { if ((error as { name?: string }).name !== "AbortError") setUser(null); });
    return () => controller.abort();
  }, []);

  if (user === undefined) return <span className="auth-loading" aria-label="로그인 상태 확인 중">•••</span>;
  if (!user) return <a className="auth-login" href="/api/auth/github/start">{t("githubLogin")}</a>;

  return <span className="auth-user">
    <Link className="auth-profile" href="/me" aria-label={`${user.displayName || user.login} 개인페이지`}>
      {user.avatarUrl && <img src={user.avatarUrl} alt="" width="28" height="28" referrerPolicy="no-referrer" />}
      <svg data-testid="github-mark" className="github-mark" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 .7a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2.24c-3.22.7-3.9-1.37-3.9-1.37-.52-1.34-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.57-.29-5.27-1.28-5.27-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.47.11-3.05 0 0 .97-.31 3.16 1.18A10.9 10.9 0 0 1 12 6.11c.98 0 1.95.13 2.86.39 2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.71 5.39-5.29 5.68.42.36.79 1.07.79 2.16v3.25c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .7Z" /></svg>
      <span data-testid="account-id">@{user.login}</span>
    </Link>
    <button type="button" disabled={busy} title={logoutError ? "로그아웃에 실패했습니다. 다시 시도하세요." : undefined} onClick={async () => {
      setBusy(true); setLogoutError(false);
      try {
        const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
        if (!response.ok) throw new Error(`AUTH_LOGOUT_${response.status}`);
        setUser(null); window.location.reload();
      } catch { setLogoutError(true); }
      finally { setBusy(false); }
    }}>{busy ? t("loggingOut") : t("logout")}</button>
    {logoutError && <span className="sr-only" role="alert">로그아웃에 실패했습니다. 다시 시도하세요.</span>}
  </span>;
}
