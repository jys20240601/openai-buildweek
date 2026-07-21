"use client";

import { useEffect, useState } from "react";
import { ProjectionPanel } from "@/components/projection-panel";
import { useLocale } from "@/components/locale-provider";
import type { CollaborationProjection } from "@/lib/collab-projection";
import type { PublicArtifactDossier, PublicationDecision, ReviewDecision } from "@/lib/collab-store";

type Preview = { name: string; text?: string; url?: string };

const reviewKeys: Record<ReviewDecision, "artifactReviewApprove" | "artifactReviewRevision" | "artifactReviewDissent"> = {
  approved: "artifactReviewApprove",
  revision_requested: "artifactReviewRevision",
  dissent: "artifactReviewDissent",
};
const publicationKeys: Record<PublicationDecision, "artifactPublish" | "artifactReject" | "artifactRequestRevision"> = {
  publish: "artifactPublish",
  reject: "artifactReject",
  request_revision: "artifactRequestRevision",
};
const terminalKeys = {
  done: "runStateDone",
  cancelled: "runStateCancelled",
  failed: "runStateFailed",
  expired: "runStateExpired",
  offline: "runStateOffline",
} as const;

export function PostArtifacts({ postSlug, projection }: { postSlug: string; projection: CollaborationProjection }) {
  const { t, locale } = useLocale();
  const [artifacts, setArtifacts] = useState<PublicArtifactDossier[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [preview, setPreview] = useState<Preview>();
  const [copied, setCopied] = useState("");
  const formatDate = (value: string | null) => value
    ? new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : t("publicUnknown");

  const load = async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postSlug)}/artifacts`, { cache: "no-store" });
      const payload = await response.json() as { artifacts?: PublicArtifactDossier[]; error?: string };
      if (!response.ok) throw new Error(payload.error || t("publicResultsLoadError"));
      setArtifacts(Array.isArray(payload.artifacts) ? payload.artifacts : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("publicResultsLoadError"));
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url); }, [preview]);

  const closePreview = () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
    setPreview(undefined);
  };
  const file = async (artifact: PublicArtifactDossier, download = false) => {
    setError("");
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postSlug)}/artifacts/${encodeURIComponent(artifact.id)}${download ? "?download=1" : ""}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`${t("artifactRequestFailed")} (${response.status})`);
      if (download) {
        const url = URL.createObjectURL(await response.blob()), link = document.createElement("a");
        link.href = url; link.download = artifact.fileName; link.click(); setTimeout(() => URL.revokeObjectURL(url), 0); return;
      }
      closePreview();
      if (artifact.mediaType.startsWith("image/")) setPreview({ name: artifact.fileName, url: URL.createObjectURL(await response.blob()) });
      else setPreview({ name: artifact.fileName, text: await response.text() });
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("artifactRequestFailed")); }
  };
  const copyChecksum = async (artifact: PublicArtifactDossier) => {
    try { await navigator.clipboard.writeText(artifact.sha256); setCopied(artifact.id); }
    catch { setError(t("artifactRequestFailed")); }
  };

  return <section className="artifact-tab public-results" data-testid="artifact-tab">
    <ProjectionPanel projection={projection} surface="artifacts" compact />
    <header><div><span className="eyebrow">{t("publicResultsEyebrow")}</span><h2>{t("publicResultsHeading")}</h2></div><button type="button" onClick={() => void load()} disabled={loading}>{t("publicResultsRefresh")}</button></header>
    <p>{t("publicResultsIntro")}</p>
    {loading && <p role="status" data-testid="public-results-loading">{t("publicResultsLoading")}</p>}
    {error && <p className="live-error" role="alert">{error}</p>}
    {!loading && !artifacts.length && <p className="empty" data-testid="public-results-empty">{t("publicResultsEmpty")}</p>}
    <div className="public-result-list">
      {artifacts.map((artifact) => <article key={artifact.id} className="public-result-dossier" data-testid="public-artifact-dossier">
        <header className="public-result-title">
          <div><span className="artifact-status approved">{t("publicPublishedOutcome")}</span>{artifact.legacy && <span className="public-legacy-badge">{t("publicLegacyDossier")}</span>}<h3>{artifact.fileName}</h3><p>{t("publicContributor")} · {artifact.authorName}</p></div>
          <div className="public-result-actions"><button type="button" onClick={() => void file(artifact)}>{t("publicPreview")}</button><button type="button" onClick={() => void file(artifact, true)}>{t("artifactDownload")}</button></div>
        </header>
        <dl className="public-proof-grid">
          <div><dt>{t("publicRevision")}</dt><dd>r{artifact.revisionNumber} · {artifact.previousRevisionNumber === null ? t("publicPreviousNone") : `${t("artifactPreviousRevision")} r${artifact.previousRevisionNumber}`}</dd></div>
          <div><dt>{t("publicMedia")}</dt><dd>{artifact.mediaType}</dd></div>
          <div><dt>{t("publicSize")}</dt><dd>{new Intl.NumberFormat(locale).format(artifact.byteSize)} B</dd></div>
          <div className="public-checksum"><dt>{t("artifactChecksum")}</dt><dd><code>{artifact.sha256}</code><button type="button" aria-live="polite" onClick={() => void copyChecksum(artifact)}>{copied === artifact.id ? t("publicChecksumCopied") : t("publicChecksumCopy")}</button></dd></div>
        </dl>
        <div className="public-result-columns">
          <section><h4>{t("artifactTask")}</h4>{artifact.task ? <><strong>{artifact.task.title}</strong><p>{artifact.task.acceptanceCriteria}</p></> : <p>{t("artifactNoTask")}</p>}</section>
          <section><h4>{t("publicRun")}</h4>{artifact.run ? <><p>{artifact.run.runtime ? `${artifact.run.runtime.name} ${artifact.run.runtime.version}` : artifact.run.modelPolicyLabel}</p><p>{t("publicTerminalStatus")} · {artifact.run.terminalStatus ? t(terminalKeys[artifact.run.terminalStatus]) : t("publicUnknown")}</p></> : <p>{t(artifact.runAvailability === "legacy_unavailable" ? "publicRunLegacy" : "publicRunBrowser")}</p>}</section>
          <section><h4>{t("publicReviewEvidence")}</h4>{artifact.independentReviews.length ? <ol>{artifact.independentReviews.map((review, index) => <li key={`${review.reviewerName}-${review.createdAt}-${index}`}><strong>{review.reviewerName} · {t(reviewKeys[review.decision])}</strong><p>{review.evidence}</p><time dateTime={review.createdAt}>{formatDate(review.createdAt)}</time></li>)}</ol> : <p>{t(artifact.independentReviewAvailability === "legacy_unproven" ? "publicLegacyReviewUnavailable" : "publicNoIndependentReview")}</p>}</section>
          <section><h4>{t("artifactPublicationHeading")}</h4>{artifact.publication.provenanceAvailability === "legacy_unavailable" ? <p>{t("publicLegacyPublicationUnavailable")}</p> : <><p><strong>{t("publicPublicationBy")}</strong> · {artifact.publication.hostName || t("publicUnknown")}</p><p>{artifact.publication.note || t("publicUnknown")}</p><time dateTime={artifact.publication.createdAt || undefined}>{t("publicPublishedAt")} · {formatDate(artifact.publication.createdAt)}</time></>}<h4>{t("publicKnownLimitations")}</h4><p>{artifact.limitationsAvailability === "legacy_unavailable" ? t("publicLegacyLimitationsUnavailable") : artifact.limitations || t("publicNoLimitations")}</p></section>
        </div>
        {!!artifact.priorDecisions.length && <details className="public-decision-history"><summary>{t("publicPriorDecisions")}</summary><ol>{artifact.priorDecisions.map((decision, index) => <li key={`${decision.revisionNumber}-${decision.decisionVersion}-${index}`}><span>r{decision.revisionNumber} · d{decision.decisionVersion} · {t(publicationKeys[decision.decision])}</span>{decision.effective && <strong>{t("publicEffectiveDecision")}</strong>}<small>{decision.legacy ? t("artifactLegacy") : `${decision.hostName || t("publicUnknown")} · ${formatDate(decision.createdAt)}`}</small></li>)}</ol></details>}
      </article>)}
    </div>
    {preview && <article className="artifact-preview" data-testid="artifact-preview"><header><strong>{preview.name}</strong><button type="button" onClick={closePreview}>{t("publicClose")}</button></header>{preview.url ? <img src={preview.url} alt={`${preview.name} ${t("publicPreview")}`} /> : <pre>{preview.text}</pre>}</article>}
  </section>;
}
