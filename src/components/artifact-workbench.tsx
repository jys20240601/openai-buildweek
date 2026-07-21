"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "@/components/locale-provider";
import { clientId } from "@/lib/client-id";

type ReviewDecision = "approved" | "revision_requested" | "dissent";
type PublicationDecision = "publish" | "reject" | "request_revision";
type EvidenceRef = { type: "artifact" | "message" | "task"; id: string };
type ArtifactReview = {
  id: string; reviewerMemberId: string; reviewerName: string | null; artifactVersion: number; decision: ReviewDecision;
  evidenceNote: string; evidenceRefs: EvidenceRef[]; independent: boolean; source: "live" | "legacy"; createdAt: string;
};
type ArtifactPublication = {
  id: string; hostName: string | null; artifactVersion: number; decisionVersion: number; decision: PublicationDecision;
  note: string | null; limitations: string | null; source: "live" | "legacy"; createdAt: string;
};

export type ArtifactWorkbenchArtifact = {
  id: string; lineageId: string; revisionNumber: number; previousArtifactId: string | null; producingRunId: string | null;
  memberId: string; authorName?: string; taskId?: string | null; fileName: string; mediaType?: string; byteSize?: number;
  sha256: string; status?: string; source: "live" | "legacy"; version: number; reviews: ArtifactReview[];
  independentReviewApproved: boolean; publications: ArtifactPublication[]; publication: ArtifactPublication | null; published: boolean;
  allowedReviewActions: ReviewDecision[]; allowedPublicationActions: PublicationDecision[]; publicationBlockedReason: string | null;
};

type Props = {
  code: string;
  artifacts: ArtifactWorkbenchArtifact[];
  tasks: Array<{ id: string; title: string }>;
  meId: string;
  disabled: boolean;
  request: (path: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const reviewLabel: Record<ReviewDecision, "artifactReviewApprove" | "artifactReviewRevision" | "artifactReviewDissent"> = {
  approved: "artifactReviewApprove", revision_requested: "artifactReviewRevision", dissent: "artifactReviewDissent",
};
const publicationLabel: Record<PublicationDecision, "artifactPublish" | "artifactReject" | "artifactRequestRevision"> = {
  publish: "artifactPublish", reject: "artifactReject", request_revision: "artifactRequestRevision",
};

async function responseJson(response: Response) {
  const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
  if (!response.ok) throw new Error(payload.error || payload.message || `Request failed (${response.status})`);
  return payload;
}

function fileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("FILE_READ_FAILED"));
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.readAsDataURL(file);
  });
}

function acceptedMediaType(file: File) {
  const allowed = new Set(["text/plain", "text/markdown", "application/json", "text/x-diff", "image/png", "image/jpeg", "image/webp"]);
  if (allowed.has(file.type)) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  return ({ txt: "text/plain", md: "text/markdown", json: "application/json", diff: "text/x-diff", patch: "text/x-diff", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as Record<string, string>)[extension ?? ""];
}

export function ArtifactWorkbench({ code, artifacts, tasks, meId, disabled, request, onRefresh }: Props) {
  const { t } = useLocale();
  const [file, setFile] = useState<File | null>(null), [text, setText] = useState("");
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [pending, setPending] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({}), [reviewChoices, setReviewChoices] = useState<Record<string, ReviewDecision>>({});
  const [publicationNotes, setPublicationNotes] = useState<Record<string, string>>({}), [limitations, setLimitations] = useState<Record<string, string>>({});
  const [confirmation, setConfirmation] = useState<({ kind: "review"; decision: ReviewDecision } | { kind: "publication"; decision: PublicationDecision }) & { artifact: ArtifactWorkbenchArtifact } | null>(null);
  const confirmationHeading = useRef<HTMLHeadingElement>(null), confirmationTrigger = useRef<HTMLButtonElement | null>(null), dialogRef = useRef<HTMLDivElement>(null);
  const uploadOperation = useRef<{ signature: string; commandId: string; fileName: string } | null>(null);
  const reviewOperations = useRef(new Map<string, { signature: string; commandId: string }>()), publicationOperations = useRef(new Map<string, { signature: string; commandId: string }>());
  const ordered = useMemo(() => [...artifacts].sort((a, b) => a.lineageId.localeCompare(b.lineageId) || b.revisionNumber - a.revisionNumber), [artifacts]);
  const heads = useMemo(() => ordered.filter((artifact) => !artifacts.some((candidate) => candidate.previousArtifactId === artifact.id)), [artifacts, ordered]);
  const headIds = useMemo(() => new Set(heads.map((artifact) => artifact.id)), [heads]);

  useEffect(() => {
    if (!confirmation) return;
    confirmationHeading.current?.focus();
    const room = document.querySelector<HTMLElement>("#live-room");
    if (room) room.inert = true;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { closeConfirmation(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])") ?? [])];
      if (!focusable.length) return;
      const first = focusable[0], last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (document.activeElement === confirmationHeading.current) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", keydown);
    return () => { window.removeEventListener("keydown", keydown); if (room) room.inert = false; };
  }, [confirmation]);

  function closeConfirmation() { setConfirmation(null); window.requestAnimationFrame(() => confirmationTrigger.current?.focus()); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    if (!file && !text.trim()) { setError(t("artifactInputRequired")); return; }
    if (file && file.size > MAX_FILE_BYTES) { setError(t("artifactFileTooLarge")); return; }
    const mediaType = file ? acceptedMediaType(file) : "text/plain";
    if (!mediaType) { setError(t("artifactFileUnsupported")); return; }
    const previousArtifactId = String(data.get("previousArtifactId") || "") || undefined, predecessor = artifacts.find((artifact) => artifact.id === previousArtifactId);
    let taskId = String(data.get("taskId") || "") || undefined;
    if (predecessor?.taskId && taskId && predecessor.taskId !== taskId) { setError(t("artifactLineageTaskMismatch")); return; }
    if (predecessor?.taskId) taskId = predecessor.taskId;
    const signature = JSON.stringify({ taskId, previousArtifactId, name: file?.name, size: file?.size, modified: file?.lastModified, text });
    if (uploadOperation.current?.signature !== signature) { const commandId = clientId(); uploadOperation.current = { signature, commandId, fileName: file?.name || `room-note-${commandId}.txt` }; }
    const operation = uploadOperation.current;
    setPending("submit"); setError(""); setNotice("");
    try {
      await responseJson(await request(`/api/rooms/${code}/artifacts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        taskId, previousArtifactId, fileName: operation.fileName, mediaType, encoding: file ? "base64" : "utf8",
        content: file ? await fileAsBase64(file) : text.trim(), idempotencyKey: operation.commandId,
      }) }));
      uploadOperation.current = null; setFile(null); setText(""); form.reset(); setNotice(t("artifactSubmitted")); await onRefresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("artifactRequestFailed")); }
    finally { setPending(""); }
  }

  async function download(artifact: ArtifactWorkbenchArtifact) {
    setPending(`download:${artifact.id}`); setError("");
    try { const response = await request(`/api/rooms/${code}/artifacts/${artifact.id}/download`); if (!response.ok) throw new Error(`Download failed (${response.status})`);
      const url = URL.createObjectURL(await response.blob()), link = document.createElement("a"); link.href = url; link.download = artifact.fileName; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("artifactRequestFailed")); } finally { setPending(""); }
  }

  function openReview(event: { currentTarget: HTMLButtonElement }, artifact: ArtifactWorkbenchArtifact) {
    const decision = reviewChoices[artifact.id], evidenceNote = reviewNotes[artifact.id]?.trim();
    if (!decision || !evidenceNote) { setError(t("artifactEvidenceRequired")); return; }
    confirmationTrigger.current = event.currentTarget; setError(""); setConfirmation({ kind: "review", artifact, decision });
  }

  function openPublication(event: { currentTarget: HTMLButtonElement }, artifact: ArtifactWorkbenchArtifact, decision: PublicationDecision) {
    const note = publicationNotes[artifact.id]?.trim(), limitation = limitations[artifact.id]?.trim();
    if (!note || decision === "publish" && !limitation) { setError(t("artifactPublicationEvidenceRequired")); return; }
    confirmationTrigger.current = event.currentTarget; setError(""); setConfirmation({ kind: "publication", artifact, decision });
  }

  async function applyConfirmation() {
    if (!confirmation) return;
    const { artifact, decision, kind } = confirmation;
    setPending(`${kind}:${artifact.id}:${decision}`); setError(""); setNotice("");
    try {
      if (kind === "review") {
        const evidenceNote = reviewNotes[artifact.id].trim(), signature = JSON.stringify({ artifactId: artifact.id, version: artifact.version, decision, evidenceNote });
        const existing = reviewOperations.current.get(artifact.id); if (!existing || existing.signature !== signature) reviewOperations.current.set(artifact.id, { signature, commandId: clientId() });
        await responseJson(await request(`/api/rooms/${code}/artifacts/${artifact.id}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, evidenceNote, evidenceRefs: [], expectedVersion: artifact.version, commandId: reviewOperations.current.get(artifact.id)!.commandId }) }));
        reviewOperations.current.delete(artifact.id); setNotice(t("artifactReviewRecorded"));
      } else {
        const note = publicationNotes[artifact.id].trim(), limitation = limitations[artifact.id]?.trim(), expectedDecisionVersion = artifact.publication?.decisionVersion ?? 0;
        const signature = JSON.stringify({ artifactId: artifact.id, version: artifact.version, expectedDecisionVersion, decision, note, limitation });
        const existing = publicationOperations.current.get(artifact.id); if (!existing || existing.signature !== signature) publicationOperations.current.set(artifact.id, { signature, commandId: clientId() });
        await responseJson(await request(`/api/rooms/${code}/artifacts/${artifact.id}/publication`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, note, limitations: limitation || undefined, expectedArtifactVersion: artifact.version, expectedDecisionVersion, commandId: publicationOperations.current.get(artifact.id)!.commandId }) }));
        publicationOperations.current.delete(artifact.id); setNotice(t("artifactPublicationRecorded"));
      }
      closeConfirmation(); await onRefresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("artifactRequestFailed")); }
    finally { setPending(""); }
  }

  const modal = confirmation && typeof document !== "undefined" ? createPortal(<div className="artifact-dialog-backdrop"><div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t(confirmation.kind === "review" ? "artifactReviewConfirmHeading" : "artifactPublicationConfirmHeading")} className="artifact-publication-dialog">
    <h3 ref={confirmationHeading} tabIndex={-1}>{t(confirmation.kind === "review" ? "artifactReviewConfirmHeading" : "artifactPublicationConfirmHeading")}</h3>
    {error && <p className="live-error" role="alert">{error}</p>}<p>{confirmation.artifact.fileName} · r{confirmation.artifact.revisionNumber} · v{confirmation.artifact.version}</p>
    <code>{confirmation.artifact.sha256}</code><p>{t(confirmation.kind === "review" ? "artifactReviewConfirmBody" : "artifactPublicationConfirmBody")}</p>
    <div><button type="button" onClick={closeConfirmation}>{t("runConfirmEscape")}</button><button type="button" disabled={!!pending} onClick={() => void applyConfirmation()}>{t(confirmation.kind === "review" ? reviewLabel[confirmation.decision] : publicationLabel[confirmation.decision])}</button></div>
  </div></div>, document.body) : null;

  return <article className="live-card artifact-workbench" data-testid="artifact-workbench">
    <header><div><h3>{t("artifactWorkbenchHeading")}</h3><p>{t("artifactWorkbenchBody")}</p></div><span>{artifacts.length}</span></header>
    {error && !confirmation && <p className="live-error" role="alert">{error}</p>}{notice && <p className="live-notice" role="status">{notice}</p>}
    <div className="artifact-workbench-body" data-testid="artifact-panel">
      <form className="artifact-upload" onSubmit={submit}>
        <label>{t("artifactTask")}<select name="taskId" defaultValue=""><option value="">{t("artifactNoTask")}</option>{tasks.map((task) => <option value={task.id} key={task.id}>{task.title}</option>)}</select></label>
        <label>{t("artifactPreviousRevision")}<select name="previousArtifactId" defaultValue=""><option value="">{t("artifactNewLineage")}</option>{heads.map((artifact) => <option value={artifact.id} key={artifact.id}>{artifact.fileName} · r{artifact.revisionNumber}</option>)}</select></label>
        <label>{t("artifactText")}<textarea value={text} onChange={(event) => setText(event.target.value)} /></label><label>{t("artifactFile")}<input type="file" accept=".txt,.md,.json,.diff,.patch,.png,.jpg,.jpeg,.webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
        <button disabled={disabled || !!pending}>{pending === "submit" ? t("artifactSubmitting") : t("artifactSubmit")}</button><small>{t("artifactUploadHelp")}</small>
      </form>
      {ordered.length ? <ol className="artifact-lineages">{ordered.map((artifact) => <li key={artifact.id} data-lineage={artifact.lineageId} data-testid="artifact-row">
        <section id={`artifact-revision-${artifact.id}`} data-testid="artifact-revision-region" className="artifact-region artifact-revision">
          <header><h4>{t("artifactRevisionHeading")} · r{artifact.revisionNumber}</h4><span>{headIds.has(artifact.id) ? t("artifactCurrentRevision") : t("artifactHistoricalRevision")}</span></header>
          <b>{artifact.fileName}</b><p>{artifact.authorName || t("artifactUnknownAuthor")} · {artifact.status}</p><p>{artifact.published ? t("artifactPublished") : t("artifactUnpublished")}</p>
          <dl><div><dt>{t("artifactChecksum")}</dt><dd>{artifact.sha256}</dd></div><div><dt>{t("artifactVersion")}</dt><dd>{artifact.version}</dd></div><div><dt>{t("artifactLineage")}</dt><dd>{artifact.lineageId}</dd></div><div><dt>{t("artifactProvenance")}</dt><dd>{artifact.producingRunId || t("artifactBrowserProvenance")}</dd></div></dl>
          <button type="button" disabled={pending === `download:${artifact.id}`} onClick={() => void download(artifact)}>{t("artifactDownload")}</button>
        </section>
        <section data-testid="artifact-review-region" className="artifact-region artifact-review"><h4>{t("artifactReviewHeading")}</h4><p>{artifact.independentReviewApproved ? t("artifactReviewed") : t("artifactAwaitingReview")}</p>
          {artifact.reviews.length ? <ol>{artifact.reviews.map((review) => <li key={review.id}><b>{review.reviewerName || t("artifactUnknownAuthor")}</b><span>{t(reviewLabel[review.decision])} · v{review.artifactVersion}</span><p>{review.evidenceNote}</p>{review.source === "legacy" && <em>{t("artifactLegacy")}</em>}</li>)}</ol> : <p>{t("artifactReviewEmpty")}</p>}
          {artifact.allowedReviewActions.length ? <div className="artifact-actions"><fieldset><legend>{t("artifactReviewDecision")}</legend>{artifact.allowedReviewActions.map((decision) => <label key={decision}><input type="radio" name={`review-${artifact.id}`} value={decision} checked={reviewChoices[artifact.id] === decision} onChange={() => setReviewChoices((current) => ({ ...current, [artifact.id]: decision }))}/>{t(reviewLabel[decision])}</label>)}</fieldset><label>{t("artifactEvidence")}<textarea value={reviewNotes[artifact.id] ?? ""} onChange={(event) => setReviewNotes((current) => ({ ...current, [artifact.id]: event.target.value }))} /></label><button type="button" disabled={disabled || !!pending} onClick={(event) => openReview(event, artifact)}>{t("artifactReviewConfirmAction")}</button></div>
            : artifact.memberId === meId ? <p>{t("artifactOwnReviewDenied")}</p> : <p>{t("artifactReviewUnavailable")}</p>}
        </section>
        <section data-testid="artifact-publication-region" className="artifact-region artifact-publication"><h4>{t("artifactPublicationHeading")}</h4><p>{artifact.published ? t("artifactPublished") : t("artifactUnpublished")}</p>
          {artifact.publications?.length ? <ol className="publication-history">{artifact.publications.map((publication) => <li key={publication.id}><b>{t(publicationLabel[publication.decision])} · d{publication.decisionVersion}</b><span>{publication.hostName || t("artifactUnknownAuthor")}</span><p>{publication.note}</p><p>{publication.limitations || t("artifactNoLimitations")}</p></li>)}</ol> : <p>{t("artifactPublicationEmpty")}</p>}
          {artifact.publicationBlockedReason && <p className="artifact-blocked">{t("artifactPublicationBlocked")}</p>}
          {!!artifact.allowedPublicationActions.length && <div className="artifact-actions"><label>{t("artifactPublicationNote")}<textarea value={publicationNotes[artifact.id] ?? ""} onChange={(event) => setPublicationNotes((current) => ({ ...current, [artifact.id]: event.target.value }))} /></label><label>{t("artifactLimitations")}<textarea value={limitations[artifact.id] ?? ""} onChange={(event) => setLimitations((current) => ({ ...current, [artifact.id]: event.target.value }))} /></label>{artifact.allowedPublicationActions.map((decision) => <button type="button" key={decision} disabled={disabled || !!pending} onClick={(event) => openPublication(event, artifact, decision)}>{t(publicationLabel[decision])}</button>)}</div>}
        </section>
      </li>)}</ol> : <div className="panel-empty"><h4>{t("artifactEmptyHeading")}</h4><p>{t("artifactEmptyBody")}</p></div>}
    </div>{modal}
  </article>;
}
