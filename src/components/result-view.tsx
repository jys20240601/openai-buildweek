"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Post } from "@/lib/data";
import { resultEvidence } from "@/lib/data";

type SavedSubmission = { id: string; author: string; artifact: string; body: string };

export function ResultView({ post }: { post: Post }) {
  const evidence = resultEvidence[post.slug] ?? {
    before: post.outline[2].body,
    after: "선택한 독립 기여를 결합한 검토 결과입니다.",
    testsBefore: "검증 전",
    testsAfter: "사람 검토와 채택 기록 완료",
    artifacts: [],
  };
  const [selected, setSelected] = useState<SavedSubmission[]>([]);
  useEffect(() => {
    const saved = localStorage.getItem(`opencollab:room:${post.slug}`);
    if (!saved) return;
    const state = JSON.parse(saved) as { submissions: SavedSubmission[]; accepted: string[] };
    setSelected(state.submissions.filter((item) => state.accepted.includes(item.id)));
  }, [post.slug]);
  const artifacts = selected.length ? selected.map((item) => ({ author: item.author, file: item.artifact, contribution: item.body })) : evidence.artifacts;

  return <main>
    <Link className="back" href={`/posts/${post.slug}`}>← 작업 상세로</Link>
    <header className="result-head"><span className="eyebrow">Proof of fix · Solved</span><h1>{post.title}</h1><p>수정 전·후를 같은 기준으로 비교하고 최종 결과에 남은 기여를 연결합니다.</p></header>
    <section className="before-after"><article><span className="eyebrow">Before</span><h2>기존 실패</h2><p>{evidence.before}</p><strong className="fail">✕ {evidence.testsBefore}</strong></article><article><span className="eyebrow">After</span><h2>공동 해결 결과</h2><p>{evidence.after}</p><strong className="pass">✓ {evidence.testsAfter}</strong></article></section>
    <section className="result-artifacts"><span className="eyebrow">Accepted contributions</span><h2>최종 결과에 남은 기여</h2>{artifacts.length ? artifacts.map((item) => <article key={`${item.author}-${item.file}`}><code>{item.file}</code><div><strong>{item.author}</strong><p>{item.contribution}</p></div><span>채택</span></article>) : <p className="empty">솔루션 룸에서 채택한 산출물이 아직 없습니다.</p>}</section>
    <section className="lineage"><span className="eyebrow">Decision log</span><h2>사람이 검토하고 결합했습니다.</h2><p>자동 병합이 아닙니다. 공개된 두 독립 결과를 게시자가 비교하고 선택했으며, 원출처와 파일별 기여 기록을 유지합니다.</p><div className="side-actions"><Link className="button dark" href={`/posts/${post.slug}/fork`}>이 결과 Fork</Link><Link className="button light" href={`/posts/${post.slug}/solve`}>기여 이력 보기</Link></div></section>
  </main>;
}
