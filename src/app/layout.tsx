import type { Metadata } from "next";
import Link from "next/link";
import { AuthNav } from "@/components/auth-nav";
import "./globals.css";
import "./game.css";
import "./live-room.css";

export const metadata: Metadata = {
  title: "모두의삽질 · WeDig — 혼자 삽질 그만, 여기서 같이 삽질.",
  description: "각자의 AI와 전문성으로 함께 완성하는 공개 공동개발 게시판",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/galmuri/dist/galmuri.css" /></head>
      <body>
        <header className="site-header">
          <Link className="brand" href="/">모두의삽질 <small>WeDig</small></Link>
          <p><span className="online-dot" /> 협업 서버 온라인 · 두더지들이 삽질 중</p>
          <nav aria-label="주요 메뉴">
            <Link className="button session-upload" href="/posts/import">세션 올리기</Link>
            <Link className="button dark" href="/posts/new">글쓰기</Link>
          </nav>
          <div className="header-account"><AuthNav /></div>
        </header>
        <div className="side-cats left" aria-hidden="true">
          <img src="/assets/agents/wedig-office-moles-v1/yellow-helmet.png" alt="" />
          <img src="/assets/agents/wedig-office-moles-v1/green-scarf.png" alt="" />
        </div>
        <div className="side-cats right" aria-hidden="true">
          <img src="/assets/agents/wedig-office-moles-v1/orange-lamp.png" alt="" />
          <img src="/assets/agents/wedig-office-moles-v1/headphones.png" alt="" />
        </div>
        {children}
      </body>
    </html>
  );
}
