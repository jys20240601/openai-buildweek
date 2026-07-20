import type { Metadata } from "next";
import { HeaderChrome } from "@/components/language-toggle";
import { LocaleProvider } from "@/components/locale-provider";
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
        <LocaleProvider>
          <HeaderChrome />
          <div className="side-cats left" aria-hidden="true">
            <img src="/assets/mole-side-v1.png" alt="" />
          </div>
          <div className="side-cats right" aria-hidden="true">
            <img src="/assets/mole-side-v1.png" alt="" />
          </div>
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
