"use client";

import Link from "next/link";
import { useState } from "react";
import type { ProjectedPost } from "@/lib/post-store";
import { Office } from "@/components/office";
import { PostArtifacts } from "@/components/post-artifacts";
import { ProjectionPanel } from "@/components/projection-panel";
import { useLocale } from "@/components/locale-provider";

type Tab = "office" | "outline" | "progress" | "artifacts";

export function PostDetail({ post }: { post: ProjectedPost }) {
  const { t } = useLocale();
  const [tab, setTab] = useState<Tab>("office");
  const [starred, setStarred] = useState(false);
  const owner = post.ownerLogin || post.ownerName || "Public contributor";
  const ownerMark = owner.slice(0, 2).toUpperCase();
  const status = post.status === "solved" ? t("solved") : post.status === "solving" ? t("solving") : t("open");

  return (
    <main className="post-page">
      <Link className="back" href="/">← Quest board</Link>
      <article className="post-header">
        <div className="post-meta"><span>{status}</span><span>{post.category}</span><span>{post.difficulty}</span><span>{post.license}</span></div>
        <h1>{post.title}</h1>
        <div className="post-author-row">
          <span className="author-mark">{ownerMark}</span>
          <span>{post.ownerLogin ? `작성자 @${post.ownerLogin}` : owner} · 공개 작업</span>
          <button className={`star ${starred ? "active" : ""}`} onClick={() => setStarred(!starred)}>★ {post.stars + (starred ? 1 : 0)}</button>
        </div>
        <ProjectionPanel projection={post.projection} surface="post" />
      </article>
      <div className="detail-tabs" role="tablist" aria-label="Project details">
        <TabButton current={tab} id="office" onClick={setTab}>{t("office")}</TabButton>
        <TabButton current={tab} id="outline" onClick={setTab}>{t("outline")}</TabButton>
        <TabButton current={tab} id="progress" onClick={setTab}>{t("progress")} {post.projection.progress}%</TabButton>
        <TabButton current={tab} id="artifacts" onClick={setTab}>{t("artifacts")}</TabButton>
      </div>
      <section className="tab-panel">
        {tab === "office" && <Office key={post.slug} postSlug={post.slug} postTitle={post.title} projection={post.projection} />}
        {tab === "outline" && <Outline post={post} />}
        {tab === "progress" && <Progress post={post} />}
        {tab === "artifacts" && <PostArtifacts postSlug={post.slug} projection={post.projection} />}
      </section>
    </main>
  );
}

function TabButton({ current, id, onClick, children }: { current: Tab; id: Tab; onClick: (tab: Tab) => void; children: React.ReactNode }) {
  return <button data-tab={id} className={current === id ? "active" : ""} role="tab" aria-selected={current === id} onClick={() => onClick(id)}>{children}</button>;
}

function Outline({ post }: { post: ProjectedPost }) {
  return (
    <div className="outline-layout">
      <nav className="toc" aria-label="Outline table of contents"><strong>README.md</strong><ol>{post.outline.map((item, index) => <li key={item.id}><a href={`#${item.id}`}><span>{String(index + 1).padStart(2, "0")}</span>{item.title}</a></li>)}</ol></nav>
      <article className="readme"><p className="file">README.md · user-authored outline</p>{post.outline.map((item, index) => <section id={item.id} key={item.id}><h2><span>{String(index + 1).padStart(2, "0")}</span>{item.title}</h2><p>{item.body}</p></section>)}</article>
    </div>
  );
}

function Progress({ post }: { post: ProjectedPost }) {
  return (
    <>
      <div className="progress-stats">
        <article><span>승인 작업</span><strong>{post.projection.task.approvedCount}</strong></article>
        <article><span>필수 작업</span><strong>{post.projection.task.requiredCount}</strong></article>
        <article><span>남은 완료 조건</span><strong>{post.projection.unmetGates.length}</strong></article>
      </div>
      <h2>Informational outline</h2>
      <p>The outline describes the work. Only approved governed tasks and completion gates change the canonical result.</p>
      <ul className="weighted">{post.outline.map((item) => <li key={item.id}><div><strong>{item.title}</strong><p>{item.body}</p></div><b>Weight {item.weight}</b></li>)}</ul>
      <Link className="button light" href={`/posts/${post.slug}/result`}>Open Results</Link>
    </>
  );
}
