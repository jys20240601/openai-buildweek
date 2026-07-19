"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Post } from "@/lib/data";
import { Office } from "./office";
import { PostArtifacts } from "./post-artifacts";

type Tab = "office" | "outline" | "progress" | "artifacts";

export function PostDetail({ post }: { post: Post }) {
  const [tab, setTab] = useState<Tab>("office");
  const [completed, setCompleted] = useState(0);
  const [starred, setStarred] = useState(false);
  const progress = useMemo(() => post.outline.slice(0, completed).reduce((sum, item) => sum + item.weight, 0), [completed, post.outline]);
  const owner=post.ownerLogin||post.ownerName||"공개 기여자";
  const ownerMark=owner.slice(0,2).toUpperCase();
  useEffect(() => setCompleted(Number(localStorage.getItem(`opencollab:progress:${post.slug}`) || 0)), [post.slug]);
  const completeNext = () => setCompleted((old) => { const next = Math.min(post.outline.length, old + 1); localStorage.setItem(`opencollab:progress:${post.slug}`, String(next)); return next; });
  return (
    <main className="post-page">
      <Link className="back" href="/">← 게시판으로</Link>
      <article className="post-header">
        <div className="post-meta"><span>{post.status === "solved" ? "완료" : post.status === "solving" ? "진행 중" : "참여 열림"}</span><span>{post.category}</span><span>{post.difficulty}</span><span>{post.license}</span></div>
        <h1>{post.title}</h1>
        <div className="post-author-row"><span className="author-mark">{ownerMark}</span><span>{post.ownerLogin?`작성자 @${post.ownerLogin}`:owner} · 공개 협업</span><button className={`star ${starred ? "active" : ""}`} onClick={() => setStarred(!starred)}>★ {post.stars + (starred ? 1 : 0)}</button></div>
      </article>
      <div className="detail-tabs" role="tablist" aria-label="작업 상세 보기">
        <TabButton current={tab} id="office" onClick={setTab}>협업 오피스</TabButton>
        <TabButton current={tab} id="outline" onClick={setTab}>전체 아웃라인</TabButton>
        <TabButton current={tab} id="progress" onClick={setTab}>진행률 <span className="tab-progress"><i style={{width:`${progress}%`}} /></span> {progress}%</TabButton>
        <TabButton current={tab} id="artifacts" onClick={setTab}>결과물</TabButton>
      </div>
      <section className="tab-panel">
        {tab === "office" && <Office key={post.slug} postSlug={post.slug} postTitle={post.title} onTaskDone={completeNext} />}
        {tab === "outline" && <Outline post={post} />}
        {tab === "progress" && <Progress post={post} completed={completed} progress={progress} />}
        {tab === "artifacts" && <PostArtifacts postSlug={post.slug} />}
      </section>
    </main>
  );
}

function TabButton({ current, id, onClick, children }: { current: Tab; id: Tab; onClick: (tab: Tab) => void; children: React.ReactNode }) { return <button className={current === id ? "active" : ""} role="tab" aria-selected={current === id} onClick={() => onClick(id)}>{children}</button>; }
function Outline({ post }: { post: Post }) { return <div className="outline-layout"><nav className="toc" aria-label="아웃라인 목차"><strong>이 문서에서</strong><ol>{post.outline.map((item, index) => <li key={item.id}><a href={`#${item.id}`}><span>{String(index + 1).padStart(2, "0")}</span>{item.title}</a></li>)}</ol></nav><article className="readme"><p className="file">README.md · 공개 작업 아웃라인</p>{post.outline.map((item,index) => <section id={item.id} key={item.id}><h2><span>{String(index+1).padStart(2,"0")}</span>{item.title}</h2><p>{item.body}</p></section>)}</article></div>; }
function Progress({ post, completed, progress }: { post: Post; completed: number; progress: number }) { return <><div className="progress-hero"><div><span className="eyebrow">Project completion</span><h2>전체 완성도</h2><p>참여자가 기록을 올리고 게시자가 완료 승인한 항목만 반영됩니다.</p></div><strong className="progress-number">{progress}%</strong></div><div className="bar" aria-label={`전체 진행률 ${progress}%`}><i style={{ width: `${progress}%` }} /></div><div className="progress-stats"><article><span>완료 항목</span><strong>{completed}</strong></article><article><span>남은 항목</span><strong>{post.outline.length-completed}</strong></article><article><span>가중 진행률</span><strong>{progress}</strong></article></div><span className="eyebrow">Approved quests</span><h2>완료 작업 {completed} / {post.outline.length}</h2><ul className="weighted">{post.outline.map((item, index) => <li key={item.id}><div><strong>{item.title}</strong><p>{item.body}</p></div><b>{item.weight}% · {index < completed ? "완료 승인" : "대기"}</b></li>)}</ul><h2>최종 결과에 남은 기여</h2><p>{completed ? `게시자가 완료 승인한 아웃라인 ${completed}개. 파일·규칙·테스트별 채택 기록은 해결 결과에 표시됩니다.` : "첫 완료 승인이 나오면 채택된 산출물과 기여자가 표시됩니다."}</p></>; }
