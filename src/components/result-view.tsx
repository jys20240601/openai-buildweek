"use client";

import Link from "next/link";
import type { ProjectedPost } from "@/lib/post-store";
import { PostArtifacts } from "@/components/post-artifacts";
import { ProjectionPanel } from "@/components/projection-panel";
import { useLocale } from "@/components/locale-provider";

export function ResultView({ post }: { post: ProjectedPost }) {
  const { t } = useLocale();
  return (
    <main>
      <Link className="back" href={`/posts/${post.slug}`}>← {t("resultBack")}</Link>
      <header className="result-head">
        <span className="eyebrow">{t("resultEyebrow")}</span>
        <h1>{post.title}</h1>
        <p>{t("resultIntro")}</p>
      </header>
      <ProjectionPanel projection={post.projection} surface="results" />
      <section className="before-after">
        <article><span className="eyebrow">{t("resultTaskProgress")}</span><h2>{post.projection.progress}% {t("resultApproved")}</h2><p>{post.projection.task.approvedCount}/{post.projection.task.requiredCount} {t("resultRequiredTasks")}</p></article>
        <article><span className="eyebrow">{t("resultPublication")}</span><h2>{post.projection.publicationReady ? t("resultReady") : t("resultBlocked")}</h2><p>{post.projection.unmetGates.length ? `${post.projection.unmetGates.length}${t("resultGatesRemain")}` : t("resultGatesSatisfied")}</p></article>
      </section>
      <PostArtifacts postSlug={post.slug} projection={post.projection} />
      <section className="lineage"><span className="eyebrow">{t("resultBoundaryEyebrow")}</span><h2>{t("resultBoundaryHeading")}</h2><p>{t("resultBoundaryBody")}</p></section>
    </main>
  );
}
