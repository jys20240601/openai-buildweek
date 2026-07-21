"use client";

import { useEffect, useRef, useState } from "react";
import { ProjectionPanel } from "@/components/projection-panel";
import { useLocale } from "@/components/locale-provider";
import type { CollaborationProjection } from "@/lib/collab-projection";
import type { PublicArtifactDossier, PublicationDecision, ReviewDecision } from "@/lib/collab-store";
import type { MessageKey } from "@/lib/i18n";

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

const releaseVersionKeys = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"] as const;
const releaseCheckKeys = ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"] as const;
const releaseStates = ["ready", "partial", "stale", "unavailable", "not_frozen"] as const;
const releaseCheckStates = ["ready", "failed", "unknown", "stale"] as const;
type ReleaseVersionKey = typeof releaseVersionKeys[number];
type ReleaseCheckKey = typeof releaseCheckKeys[number];
type ReleaseState = typeof releaseStates[number];
type ReleaseCheckState = typeof releaseCheckStates[number];
type ReleaseSnapshot = {
  state: ReleaseState;
  releaseId: string | null;
  observedAt: string | null;
  versions: Record<ReleaseVersionKey, string | null>;
  checks: Array<{ key: ReleaseCheckKey; state: ReleaseCheckState }>;
};

const releaseStateKeys: Record<ReleaseState, MessageKey> = {
  ready: "releaseStateReady",
  partial: "releaseStatePartial",
  stale: "releaseStateStale",
  unavailable: "releaseStateUnavailable",
  not_frozen: "releaseStateNotFrozen",
};
const releaseVersionLabelKeys: Record<ReleaseVersionKey, MessageKey> = {
  app: "releaseVersionApp",
  connector: "releaseVersionConnector",
  node: "releaseVersionNode",
  codex: "releaseVersionCodex",
  modelPolicy: "releaseVersionModelPolicy",
  schema: "releaseVersionSchema",
  rubric: "releaseVersionRubric",
};
const releaseCheckLabelKeys: Record<ReleaseCheckKey, MessageKey> = {
  application: "releaseCheckApplication",
  database: "releaseCheckDatabase",
  artifactStorage: "releaseCheckArtifactStorage",
  connectorCompatibility: "releaseCheckConnectorCompatibility",
  publicOrigin: "releaseCheckPublicOrigin",
};
const releaseCheckStateKeys: Record<ReleaseCheckState, MessageKey> = {
  ready: "releaseCheckReady",
  failed: "releaseCheckFailed",
  unknown: "releaseCheckUnknown",
  stale: "releaseCheckStale",
};
const releaseExplanationKeys: Record<ReleaseCheckKey, Record<Exclude<ReleaseCheckState, "stale">, MessageKey>> = {
  application: { ready: "releaseApplicationReady", failed: "releaseApplicationFailed", unknown: "releaseApplicationUnknown" },
  database: { ready: "releaseDatabaseReady", failed: "releaseDatabaseFailed", unknown: "releaseDatabaseUnknown" },
  artifactStorage: { ready: "releaseArtifactStorageReady", failed: "releaseArtifactStorageFailed", unknown: "releaseArtifactStorageUnknown" },
  connectorCompatibility: { ready: "releaseConnectorReady", failed: "releaseConnectorFailed", unknown: "releaseConnectorUnknown" },
  publicOrigin: { ready: "releasePublicOriginReady", failed: "releasePublicOriginFailed", unknown: "releasePublicOriginUnknown" },
};

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function safeReleaseValue(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFC").trim();
  return normalized && [...normalized].length <= 200 && !/[\u0000-\u001f\u007f]/.test(normalized) ? normalized : null;
}

function normalizeRelease(value: unknown): ReleaseSnapshot {
  const root = object(value);
  const sourceVersions = object(root?.versions);
  const versions = Object.fromEntries(releaseVersionKeys.map((key) => [key, safeReleaseValue(sourceVersions?.[key])])) as ReleaseSnapshot["versions"];
  const sourceChecks = Array.isArray(root?.checks) ? root.checks : [];
  const checks = releaseCheckKeys.map((key) => {
    const source = sourceChecks.map(object).find((check) => check?.key === key);
    const state = releaseCheckStates.includes(source?.state as ReleaseCheckState) ? source!.state as ReleaseCheckState : "unknown";
    return { key, state };
  });
  const candidate = releaseStates.includes(root?.state as ReleaseState) ? root!.state as ReleaseState : "unavailable";
  const releaseId = safeReleaseValue(root?.releaseId);
  const observedAtValue = safeReleaseValue(root?.observedAt);
  const observedAt = observedAtValue && Number.isFinite(Date.parse(observedAtValue)) ? observedAtValue : null;
  const complete = releaseId !== null && observedAt !== null && Object.values(versions).every((entry) => entry !== null) && checks.every((check) => check.state === "ready");
  return { state: candidate === "ready" && !complete ? "partial" : candidate, releaseId, observedAt, versions, checks };
}

const emptyRelease = normalizeRelease({ state: "not_frozen", releaseId: null, observedAt: null, versions: {}, checks: [] });

export function PostArtifacts({ postSlug, projection }: { postSlug: string; projection: CollaborationProjection }) {
  const { t, locale } = useLocale();
  const [artifacts, setArtifacts] = useState<PublicArtifactDossier[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [preview, setPreview] = useState<Preview>();
  const [copied, setCopied] = useState("");
  const [release, setRelease] = useState<ReleaseSnapshot>(emptyRelease);
  const [releaseLoading, setReleaseLoading] = useState(true), [releaseError, setReleaseError] = useState(false);
  const releaseAbort = useRef<AbortController | undefined>(undefined), releaseGeneration = useRef(0), releaseInFlight = useRef(false);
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

  const loadRelease = async () => {
    if (releaseInFlight.current) return;
    releaseInFlight.current = true;
    const generation = ++releaseGeneration.current, controller = new AbortController();
    releaseAbort.current?.abort(); releaseAbort.current = controller;
    setReleaseLoading(true); setReleaseError(false);
    try {
      const response = await fetch(`/api/release?slug=${encodeURIComponent(postSlug)}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("RELEASE_UNAVAILABLE");
      const snapshot = normalizeRelease(await response.json());
      if (generation === releaseGeneration.current) setRelease(snapshot);
    } catch (cause) {
      if (generation === releaseGeneration.current && !(cause instanceof DOMException && cause.name === "AbortError")) {
        setRelease((current) => ({ ...current, state: "unavailable" }));
        setReleaseError(true);
      }
    } finally {
      if (generation === releaseGeneration.current) {
        releaseInFlight.current = false;
        setReleaseLoading(false);
      }
    }
  };

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void loadRelease();
    return () => { releaseGeneration.current += 1; releaseAbort.current?.abort(); releaseInFlight.current = false; };
  }, [postSlug]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const releaseEmpty = release.releaseId === null && Object.values(release.versions).every((value) => value === null);
  const releaseExplanation = (key: ReleaseCheckKey, state: ReleaseCheckState) => state === "stale"
    ? t("releaseStaleRecovery")
    : t(releaseExplanationKeys[key][state]);

  return <section className="artifact-tab public-results" data-testid="artifact-tab">
    <ProjectionPanel projection={projection} surface="artifacts" compact />
    <header><div><span className="eyebrow">{t("publicResultsEyebrow")}</span><h2>{t("publicResultsHeading")}</h2></div><button type="button" onClick={() => void load()} disabled={loading}>{t("publicResultsRefresh")}</button></header>
    <p>{t("publicResultsIntro")}</p>
    <section className="release-panel" data-testid="release-panel" data-release-state={release.state}>
      <header className="release-panel-header">
        <div><span className="eyebrow">{t("releaseEyebrow")}</span><h3>{t("releaseHeading")}</h3></div>
        <button className="release-refresh" type="button" onClick={() => void loadRelease()} disabled={releaseLoading}>
          {t(releaseLoading ? "releaseChecking" : "releaseRefresh")}
        </button>
      </header>
      <div className={`release-state ${release.state.replace("_", "-")}`}>
        <strong>{t(releaseStateKeys[release.state])}</strong>
        <dl className="release-summary">
          <div><dt>{t("releaseIdLabel")}</dt><dd>{release.releaseId || t("releaseMissing")}</dd></div>
          {release.observedAt && <div><dt>{t("releaseObservedAt")}</dt><dd><time dateTime={release.observedAt}>{formatDate(release.observedAt)}</time></dd></div>}
        </dl>
      </div>
      {releaseLoading && <p className="release-notice" role="status">{t("releaseLoading")}</p>}
      {releaseError && <p className="release-notice release-error" role="alert">{t("releaseError")}</p>}
      {!releaseLoading && !releaseError && releaseEmpty && <div className="release-empty"><strong>{t("releaseEmptyHeading")}</strong><p>{t("releaseEmptyBody")}</p></div>}
      {!releaseLoading && !releaseError && release.state === "stale" && <p className="release-notice">{t("releaseStaleRecovery")}</p>}
      <section className="release-evidence-group" aria-labelledby="release-version-heading">
        <h4 id="release-version-heading">{t("releaseVersionsHeading")}</h4>
        <dl className="release-version-list">
          {releaseVersionKeys.map((key) => <div key={key}><dt>{t(releaseVersionLabelKeys[key])}</dt><dd>{release.versions[key] || t("releaseMissing")}</dd></div>)}
        </dl>
      </section>
      <section className="release-evidence-group" aria-labelledby="release-readiness-heading">
        <h4 id="release-readiness-heading">{t("releaseReadinessHeading")}</h4>
        <ul className="release-readiness-list" aria-label={t("releaseReadinessHeading")}>
          {release.checks.map((check) => <li key={check.key} data-check-state={check.state}>
            <div><strong>{t(releaseCheckLabelKeys[check.key])}</strong><span>{t(releaseCheckStateKeys[check.state])}</span></div>
            <p>{releaseExplanation(check.key, check.state)}</p>
          </li>)}
        </ul>
      </section>
    </section>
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
