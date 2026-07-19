"use client";

import { useEffect, useState } from "react";

type GitHubUser = { id: string; login: string; displayName: string; avatarUrl: string };

export function ImportSession() {
  const [user, setUser] = useState<GitHubUser | null>();
  const [origin, setOrigin] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setOrigin(window.location.origin);
    void fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) return null;
        if (!response.ok) throw new Error("로그인 상태를 확인하지 못했습니다.");
        const payload = await response.json() as GitHubUser | { user?: GitHubUser | null };
        return "id" in payload ? payload : payload.user ?? null;
      })
      .then(setUser)
      .catch((cause: unknown) => { if ((cause as { name?: string }).name !== "AbortError") { setUser(null); setError(cause instanceof Error ? cause.message : "로그인 상태를 확인하지 못했습니다."); } });
    return () => controller.abort();
  }, []);

  const copy = async (label: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(label); window.setTimeout(() => setCopied(""), 1500); }
    catch { setError("클립보드 복사에 실패했습니다. 텍스트를 직접 선택해 주세요."); }
  };

  const issueToken = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/agent-token", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" });
      const payload = await response.json().catch(() => ({})) as { token?: unknown; error?: unknown };
      if (response.status === 401) { setUser(null); throw new Error("로그인이 만료됐습니다. GitHub로 다시 로그인해 주세요."); }
      if (!response.ok || typeof payload.token !== "string" || !payload.token) throw new Error(typeof payload.error === "string" ? payload.error : "Agent 토큰을 발급하지 못했습니다.");
      setToken(payload.token);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Agent 토큰을 발급하지 못했습니다."); }
    finally { setBusy(false); }
  };

  if (user === undefined) return <p className="import-auth-status" role="status">GitHub 로그인 상태 확인 중…</p>;
  if (!user) return <section className="import-auth-card"><h2>GitHub 로그인이 필요합니다</h2><p>내 계정 전용 Agent 토큰으로만 게시 초안을 만들 수 있습니다.</p><a className="button dark" href="/api/auth/github/start?next=%2Fposts%2Fimport">GitHub 로그인</a>{error && <p className="live-error" role="alert">{error}</p>}</section>;

  const oneLine = `모두의삽질 비공개 게시글 초안을 자동 생성하고 중앙 서버에 업로드해줘. 현재 대화에서 공개 가능한 작업만 title, goal, currentResult, stuckPoint, neededHelp, doneWhen, license(CC-BY-4.0)로 정리해. Windows 한글 손상을 막기 위해 PowerShell 웹 요청은 쓰지 말고 Node.js fetch를 사용하되 Node.js 소스는 ASCII 문자만 사용하고 모든 비ASCII 초안 값은 JSON에서 \\uXXXX escape로 작성해(실제 한글을 PowerShell here-string이나 명령 인자에 넣지 마). POST ${origin}/api/mcp 에 Authorization: Bearer ${token}, Content-Type: application/json, Accept: application/json, text/event-stream 및 MCP-Protocol-Version: 2025-06-18 헤더와 JSON-RPC tools/call의 create_post_draft를 정확히 한 번 호출해. 글만 작성하고 끝내지 말고 중앙 업로드 성공을 확인해 result.structuredContent.previewUrl만 보여줘. 비밀키·개인정보·전체 대화는 제외하고 이 토큰을 출력하거나 파일에 저장·재사용하지 마. 공개 발행은 하지 마.`;

  return <section className="import-agent-flow">
    <p className="import-account"><strong>{user.displayName || user.login}</strong> 계정으로 연결합니다.</p>
    <ol className="steps">
      <li><strong>내 Agent 토큰을 한 번 발급합니다.</strong><br />계정과 연결된 초안만 만들 수 있습니다.</li>
      <li><strong>아래 한 줄을 Codex에 붙여넣습니다.</strong><br />별도 PowerShell 설정 없이 현재 대화를 게시 초안으로 정리합니다.</li>
      <li><strong>Codex가 돌려준 미리보기 주소를 엽니다.</strong><br />사람이 확인한 뒤에만 실제 게시물로 공개됩니다.</li>
    </ol>
    {!token ? <button className="button dark issue-token" type="button" disabled={busy} onClick={issueToken}>{busy ? "토큰 발급 중…" : "Agent 토큰 발급"}</button> : <>
      <p className="notice"><strong>개인 Codex 세션에만 붙여넣으세요.</strong> 한 줄에 계정 토큰이 포함되며 지금 화면에서 한 번만 표시됩니다. 공개 채팅이나 파일에는 남기지 마세요.</p>
      <div className="copy-block"><strong>Codex에 붙여넣을 한 줄</strong><code>{oneLine}</code><button className="button dark" type="button" onClick={() => copy("one-line", oneLine)}>{copied === "one-line" ? "복사됨" : "한 줄 복사"}</button></div>
    </>}
    {error && <p className="live-error" role="alert">{error}</p>}
  </section>;
}
