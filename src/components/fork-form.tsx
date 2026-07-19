"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Post } from "@/lib/data";

export function ForkForm({ post }: { post: Post }) {
  const router = useRouter();
  const [title, setTitle] = useState(`${post.title} — Fork`);
  const [changes, setChanges] = useState("");
  return <form className="form-card" onSubmit={(event) => {
    event.preventDefault();
    const slug = `${post.slug}-fork-${Date.now()}`;
    localStorage.setItem(`opencollab:fork:${slug}`, JSON.stringify({ slug, title, changes, parentSlug: post.slug, parentTitle: post.title, createdAt: new Date().toISOString() }));
    router.push(`/forks/${slug}`);
  }}><label>원본 작업<input readOnly value={post.title} /></label><label>새 작업 제목<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>원본에서 달라진 점<textarea required value={changes} onChange={(event) => setChanges(event.target.value)} placeholder="새 목적·자료·조건을 명확히 적어주세요." /></label><p className="notice">공개 문제 카드·허용 산출물·테스트·라이선스만 복사합니다. 원출처와 기여자 표시는 제거할 수 없습니다.</p><button className="button dark">Fork 만들기</button></form>;
}
