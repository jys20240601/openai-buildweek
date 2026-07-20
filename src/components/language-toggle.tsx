"use client";

import Link from "next/link";
import { AuthNav } from "@/components/auth-nav";
import { useLocale } from "@/components/locale-provider";

export function LanguageToggle() {
  const { locale, setLocale } = useLocale();
  const next = locale === "ko" ? "en" : "ko";
  return (
    <button
      className="language-toggle"
      data-testid="locale-toggle"
      type="button"
      aria-label={locale === "ko" ? "Switch to English" : "한국어로 전환"}
      onClick={() => setLocale(next)}
    >
      <span className={locale === "ko" ? "active" : ""}>KO</span>
      <span aria-hidden="true">/</span>
      <span className={locale === "en" ? "active" : ""}>EN</span>
    </button>
  );
}

export function HeaderChrome() {
  const { t } = useLocale();
  return (
    <header className="site-header">
      <Link className="brand" data-testid="site-brand" href="/">
        모두의 삽질 <small>WeDig</small><span className="sr-only">모두의삽질</span>
      </Link>
      <p><span className="online-dot" /> {t("serverOnline")}</p>
      <nav className="site-nav" aria-label="Primary navigation">
        <LanguageToggle />
        <Link className="button session-upload" href="/posts/import">{t("importSession")}</Link>
        <Link className="button dark" href="/posts/new">{t("writePost")}</Link>
      </nav>
      <div className="header-account"><AuthNav /></div>
    </header>
  );
}
