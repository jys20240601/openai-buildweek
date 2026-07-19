"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type GitHubUser = { id: string; githubId: string; login: string; displayName: string; avatarUrl: string };

export function AuthNav() {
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
  if (!user) return <a className="auth-login" href="/api/auth/github/start">GitHub 로그인</a>;

  return <span className="auth-user">
    <Link className="auth-profile" href="/me" aria-label={`${user.displayName || user.login} 개인페이지`}>
      {user.avatarUrl && <img src={user.avatarUrl} alt="" width="28" height="28" referrerPolicy="no-referrer" />}
      <span>{user.displayName || user.login}</span>
    </Link>
    <button type="button" disabled={busy} title={logoutError ? "로그아웃에 실패했습니다. 다시 시도하세요." : undefined} onClick={async () => {
      setBusy(true); setLogoutError(false);
      try {
        const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
        if (!response.ok) throw new Error(`AUTH_LOGOUT_${response.status}`);
        setUser(null); window.location.reload();
      } catch { setLogoutError(true); }
      finally { setBusy(false); }
    }}>{busy ? "로그아웃 중…" : "로그아웃"}</button>
    {logoutError && <span className="sr-only" role="alert">로그아웃에 실패했습니다. 다시 시도하세요.</span>}
  </span>;
}
