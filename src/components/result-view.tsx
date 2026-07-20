"use client";

import Link from "next/link";
import type { ProjectedPost } from "@/lib/post-store";
import { PostArtifacts } from "@/components/post-artifacts";
import { ProjectionPanel } from "@/components/projection-panel";

export function ResultView({ post }: { post: ProjectedPost }) {
  return (
    <main>
      <Link className="back" href={`/posts/${post.slug}`}>← Project details</Link>
      <header className="result-head">
        <span className="eyebrow">Governed result</span>
        <h1>{post.title}</h1>
        <p>Approved task progress and publication readiness remain separate until every canonical gate passes.</p>
      </header>
      <ProjectionPanel projection={post.projection} surface="results" />
      <section className="before-after">
        <article><span className="eyebrow">Task progress</span><h2>{post.projection.progress}% approved</h2><p>{post.projection.task.approvedCount} of {post.projection.task.requiredCount} required tasks are approved.</p></article>
        <article><span className="eyebrow">Publication</span><h2>{post.projection.publicationReady ? "Ready" : "Blocked"}</h2><p>{post.projection.unmetGates.length ? `${post.projection.unmetGates.length} canonical gate(s) remain.` : "Every canonical gate is satisfied."}</p></article>
      </section>
      <PostArtifacts postSlug={post.slug} projection={post.projection} />
      <section className="lineage"><span className="eyebrow">Decision boundary</span><h2>Only approved public outcomes appear here.</h2><p>Pending and rejected room artifacts stay behind active room authorization. User-authored names and content are rendered verbatim.</p></section>
    </main>
  );
}
