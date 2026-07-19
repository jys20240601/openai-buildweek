"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Post } from "@/lib/data";

type Filter = "all" | Post["status"] | Post["category"];
const FILTERS: Array<[Filter,string]> = [["all","전체"],["open","모집 중"],["solving","진행 중"],["solved","완료"],["게임 개발","게임"],["소프트웨어 개발","소프트웨어"],["AI·데이터","AI·데이터"],["보안·신뢰","보안"],["교육","교육"]];
const STATUS_LABEL:Record<Post["status"],string>={open:"모집 중",solving:"진행 중",solved:"완료"};
const PROGRESS:Record<Post["status"],number>={open:15,solving:42,solved:100};

export function Board({ posts }: { posts: Post[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [starred, setStarred] = useState<string[]>([]);
  const visible = useMemo(() => {
    const list = filter === "all" ? posts : posts.filter((post) => post.status === filter || post.category === filter);
    return [...list].sort((a, b) => b.stars - a.stars);
  }, [posts, filter]);

  return (
    <>
      <div className="filters" role="group" aria-label="게시판 분류">
        {FILTERS.map(([key,label]) => (
          <button aria-pressed={filter === key} className={filter === key ? "active" : ""} key={key} onClick={() => setFilter(key)}>{label}{key === "all" ? ` ${posts.length}` : ""}</button>
        ))}
      </div>
      <p className="count">현재 {visible.length}개의 공개 작업</p>
      <section className="post-list" aria-label="게시글 목록">
        {visible.map((post) => {
          const active = starred.includes(post.slug);
          const progress=PROGRESS[post.status];
          return (
            <article className="post-card" key={post.slug}>
              <div className="post-copy">
                <div className="post-card-meta"><span className={`status ${post.status}`}>{STATUS_LABEL[post.status]}</span><span>{post.category}</span><span>{post.difficulty}</span><span>{post.license}</span>{post.ownerLogin&&<small>@{post.ownerLogin}</small>}</div>
                <h2><Link href={`/posts/${post.slug}`}>{post.title}</Link></h2>
                <p>{post.summary}</p>
                <div className="post-card-bottom">
                  <div className="card-progress"><i><b style={{width:`${progress}%`}} /></i><span>{progress}%</span></div>
                  <ul className="tags">{post.roles.slice(0,3).map((role) => <li key={role}>{role}</li>)}</ul>
                  <Link className="join-link" href={`/posts/${post.slug}#live-room`}>협업 참여 →</Link>
                </div>
              </div>
              <button className={`star ${active ? "active" : ""}`} aria-pressed={active} onClick={() => setStarred((old) => active ? old.filter((slug) => slug !== post.slug) : [...old, post.slug])}>★ {post.stars + (active ? 1 : 0)}</button>
            </article>
          );
        })}
      </section>
    </>
  );
}
