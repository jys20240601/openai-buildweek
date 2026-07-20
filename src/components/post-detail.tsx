"use client";

import Link from "next/link";
import { useState, type KeyboardEvent } from "react";
import type { ProjectedPost } from "@/lib/post-store";
import { Office } from "@/components/office";
import { PostArtifacts } from "@/components/post-artifacts";
import { ProjectionPanel } from "@/components/projection-panel";
import { useLocale } from "@/components/locale-provider";

type Tab = "office" | "outline" | "progress" | "artifacts";
const TABS: Tab[] = ["office", "outline", "progress", "artifacts"];

export function PostDetail({ post }: { post: ProjectedPost }) {
  const { t } = useLocale();
  const [tab, setTab] = useState<Tab>("office");
  const [starred, setStarred] = useState(false);
  const [projection, setProjection] = useState(post.projection);
  const owner = post.ownerLogin || post.ownerName || "Public contributor";
  const ownerMark = owner.slice(0, 2).toUpperCase();
  const status = post.status === "solved" ? t("solved") : post.status === "solving" ? t("solving") : t("open");
  const moveTabFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.target || !(event.target instanceof HTMLButtonElement)) return;
    const current = TABS.indexOf(event.target.dataset.tab as Tab);
    if (current < 0) return;
    const next = event.key === "ArrowRight" ? (current + 1) % TABS.length
      : event.key === "ArrowLeft" ? (current - 1 + TABS.length) % TABS.length
      : event.key === "Home" ? 0
      : event.key === "End" ? TABS.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    document.getElementById(`post-tab-${TABS[next]}`)?.focus();
  };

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
        <ProjectionPanel projection={projection} surface="post" />
      </article>
      <div className="detail-tabs" role="tablist" aria-label="Project details" onKeyDown={moveTabFocus}>
        <TabButton current={tab} id="office" onClick={setTab}>{t("office")}</TabButton>
        <TabButton current={tab} id="outline" onClick={setTab}>{t("outline")}</TabButton>
        <TabButton current={tab} id="progress" onClick={setTab}>{t("progress")} {projection.progress}%</TabButton>
        <TabButton current={tab} id="artifacts" onClick={setTab}>{t("artifacts")}</TabButton>
      </div>
      <section id="post-panel-office" className="tab-panel" role="tabpanel" aria-labelledby="post-tab-office" hidden={tab !== "office"}>
        {tab === "office" && <Office key={post.slug} postSlug={post.slug} postTitle={post.title} projection={projection} onProjectionChange={setProjection} />}
      </section>
      <section id="post-panel-outline" className="tab-panel" role="tabpanel" aria-labelledby="post-tab-outline" hidden={tab !== "outline"}>
        {tab === "outline" && <Outline post={post} />}
      </section>
      <section id="post-panel-progress" className="tab-panel" role="tabpanel" aria-labelledby="post-tab-progress" hidden={tab !== "progress"}>
        {tab === "progress" && <Progress post={post} projection={projection} />}
      </section>
      <section id="post-panel-artifacts" className="tab-panel" role="tabpanel" aria-labelledby="post-tab-artifacts" hidden={tab !== "artifacts"}>
        {tab === "artifacts" && <PostArtifacts postSlug={post.slug} projection={projection} />}
      </section>
    </main>
  );
}

function TabButton({ current, id, onClick, children }: { current: Tab; id: Tab; onClick: (tab: Tab) => void; children: React.ReactNode }) {
  return <button id={`post-tab-${id}`} data-tab={id} className={current === id ? "active" : ""} role="tab" aria-selected={current === id} aria-controls={`post-panel-${id}`} tabIndex={current === id ? 0 : -1} onClick={() => onClick(id)}>{children}</button>;
}

function Outline({ post }: { post: ProjectedPost }) {
  return (
    <div className="outline-layout">
      <nav className="toc" aria-label="Outline table of contents"><strong>README.md</strong><ol>{post.outline.map((item, index) => <li key={item.id}><a href={`#${item.id}`}><span>{String(index + 1).padStart(2, "0")}</span>{item.title}</a></li>)}</ol></nav>
      <article className="readme"><p className="file">README.md · user-authored outline</p>{post.outline.map((item, index) => <section id={item.id} key={item.id}><h2><span>{String(index + 1).padStart(2, "0")}</span>{item.title}</h2><p>{item.body}</p></section>)}</article>
    </div>
  );
}

function Progress({ post, projection }: { post: ProjectedPost; projection: ProjectedPost["projection"] }) {
  return (
    <>
      <div className="progress-stats">
        <article><span>승인 작업</span><strong>{projection.task.approvedCount}</strong></article>
        <article><span>필수 작업</span><strong>{projection.task.requiredCount}</strong></article>
        <article><span>남은 완료 조건</span><strong>{projection.unmetGates.length}</strong></article>
      </div>
      <h2>Informational outline</h2>
      <p>The outline describes the work. Only approved governed tasks and completion gates change the canonical result.</p>
      <ul className="weighted">{post.outline.map((item) => <li key={item.id}><div><strong>{item.title}</strong><p>{item.body}</p></div><b>Weight {item.weight}</b></li>)}</ul>
      <Link className="button light" href={`/posts/${post.slug}/result`}>Open Results</Link>
    </>
  );
}
