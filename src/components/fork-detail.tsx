"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Fork = { slug: string; title: string; changes: string; parentSlug: string; parentTitle: string; createdAt: string };

export function ForkDetail({ slug }: { slug: string }) {
  const [fork, setFork] = useState<Fork>();
  useEffect(() => { const saved = localStorage.getItem(`opencollab:fork:${slug}`); if (saved) setFork(JSON.parse(saved) as Fork); }, [slug]);
  if (!fork) return <main><p>Fork 계보를 불러오는 중입니다.</p></main>;
  return <main><span className="eyebrow">Fork lineage · Child</span><h1>{fork.title}</h1><section className="lineage"><h2>원본에서 달라진 점</h2><p>{fork.changes}</p><h2>계보</h2><div className="fork-tree"><Link href={`/posts/${fork.parentSlug}`}>{fork.parentTitle}</Link><span>↓ Fork</span><strong>{fork.title}</strong></div><p>원본 라이선스·출처·기여자 기록을 유지합니다. 생성: {new Date(fork.createdAt).toLocaleString("ko-KR")}</p></section><div className="side-actions"><Link className="button dark" href={`/posts/${fork.parentSlug}`}>원본과 비교</Link><Link className="button light" href="/">게시판</Link></div></main>;
}
