"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Post } from "@/lib/data";
import type { ProjectedPost } from "@/lib/post-store";
import { useLocale } from "@/components/locale-provider";
import { ProjectionPanel } from "@/components/projection-panel";

type Filter = "all" | Post["status"] | Post["category"];
const PAGE_SIZE = 12;
const FILTERS: Array<[Filter, "all" | "open" | "solving" | "solved" | string]> = [
  ["all", "all"],
  ["open", "open"],
  ["solving", "solving"],
  ["solved", "solved"],
  ["게임 개발", "Game 🎮"],
  ["소프트웨어 개발", "Software 💻"],
  ["AI·데이터", "AI/Data 🤖"],
  ["보안·신뢰", "Security 🔐"],
  ["교육", "Education 🎓"],
];
const CATEGORY_LABEL: Partial<Record<Post["category"], string>> = {
  "게임 개발": "Game 🎮",
  "소프트웨어 개발": "Software 💻",
  "AI·데이터": "AI/Data 🤖",
  "보안·신뢰": "Security 🔐",
  "교육": "Education 🎓",
};

function newestFirst(left: ProjectedPost, right: ProjectedPost) {
  return (right.createdAt ?? "").localeCompare(left.createdAt ?? "") || right.slug.localeCompare(left.slug);
}

export function Board({ posts, initialPage = 1 }: { posts: ProjectedPost[]; initialPage?: number }) {
  const { t } = useLocale();
  const [filter, setFilter] = useState<Filter>("all");
  const [starred, setStarred] = useState<string[]>([]);
  const visible = useMemo(() => {
    const list = filter === "all" ? posts : posts.filter((post) => post.status === filter || post.category === filter);
    return [...list].sort(newestFirst);
  }, [posts, filter]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(Math.max(Number.isSafeInteger(initialPage) ? initialPage : 1, 1), pageCount);
  const pagePosts = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const statusLabel: Record<Post["status"], string> = { open: t("open"), solving: t("solving"), solved: t("solved") };

  return (
    <>
      <div className="filters" role="group" aria-label="Board filters">
        {FILTERS.map(([key, label]) => (
          <button aria-pressed={filter === key} className={filter === key ? "active" : ""} key={key} onClick={() => setFilter(key)}>
            {key === "all" || key === "open" || key === "solving" || key === "solved" ? t(key) : label}
            {key === "all" ? ` ${posts.length}` : ""}
          </button>
        ))}
      </div>
      <p className="count">{visible.length} {t("publicWork")}</p>
      <section className="post-list" aria-label="Post list">
        {pagePosts.map((post) => {
          const active = starred.includes(post.slug);
          return (
            <article className="post-card" data-board-card data-post-slug={post.slug} key={post.slug}>
              <div className="post-copy">
                <div className="post-card-meta">
                  <span className={`status ${post.status}`}>{statusLabel[post.status]}</span>
                  <span data-testid="category-label">{CATEGORY_LABEL[post.category] ?? post.category}</span>
                  <span>{post.difficulty}</span>
                  <span>{post.license}</span>
                  {post.ownerLogin && <small>@{post.ownerLogin}</small>}
                </div>
                <h2><Link href={`/posts/${post.slug}`}>{post.title}</Link></h2>
                <p>{post.summary}</p>
                <ProjectionPanel projection={post.projection} surface="board" compact />
                <div className="post-card-bottom">
                  <ul className="tags">{post.roles.slice(0, 3).map((role) => <li key={role}>{role}</li>)}</ul>
                  <Link className="join-link" href={`/posts/${post.slug}#live-room`}>{t("join")}</Link>
                </div>
              </div>
              <button className={`star ${active ? "active" : ""}`} aria-pressed={active} onClick={() => setStarred((old) => active ? old.filter((slug) => slug !== post.slug) : [...old, post.slug])}>★ {post.stars + (active ? 1 : 0)}</button>
            </article>
          );
        })}
      </section>
      {pageCount > 1 && (
        <nav className="pagination" data-current-page={currentPage} aria-label="Board pages">
          <Link aria-disabled={currentPage === 1} href={`/?page=${Math.max(1, currentPage - 1)}`}>{t("previous")}</Link>
          {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => (
            <Link aria-current={page === currentPage ? "page" : undefined} href={`/?page=${page}`} key={page}>{page}</Link>
          ))}
          <Link aria-disabled={currentPage === pageCount} href={`/?page=${Math.min(pageCount, currentPage + 1)}`}>{t("next")}</Link>
        </nav>
      )}
    </>
  );
}
