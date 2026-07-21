"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/components/locale-provider";
import type { MessageKey } from "@/lib/i18n";

type TimelineItem = {
  id: string;
  sequence: number;
  type: string;
  summaryKey?: string;
  summaryArgs?: Record<string, string | number | boolean | null>;
  actor: { id: string; displayName: string | null } | null;
  target: { kind?: string; type?: string; id: string; label?: string | null };
  targetMember?: { id: string; displayName: string | null } | null;
  causeEventId: string | null;
  cause?: { id: string; sequence: number } | null;
  correlationId: string | null;
  body?: string;
  speechKind?: string | null;
  createdAt: string;
};

function eventLabelKey(type:string):MessageKey {
  if(type==="message.created")return "timelineEventMessage";
  if(type==="movement.intent_created")return "timelineEventMovement";
  if(type==="artifact.revision_submitted"||type==="artifact.submitted")return "timelineEventArtifact";
  if(type==="artifact.review_recorded"||type==="artifact.reviewed")return "timelineEventReview";
  if(type==="artifact.publication_decided")return "timelineEventPublication";
  if(type.startsWith("task."))return "timelineEventTask";
  if(type.startsWith("agent.run")||type.startsWith("agent.wakeup"))return "timelineEventRun";
  if(type.startsWith("membership."))return "timelineEventMembership";
  if(type.startsWith("connector."))return "timelineEventConnector";
  if(type.startsWith("role.contract"))return "timelineEventRole";
  return "timelineEventChange";
}

type Props = {
  code: string;
  latestSequence: number;
  request: (path: string, init?: RequestInit) => Promise<Response>;
  onRepair: (force?: boolean) => Promise<void>;
};

export function CausalTimeline({ code, latestSequence, request, onRepair }: Props) {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<TimelineItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info,setInfo]=useState(""),[announcement,setAnnouncement]=useState("");
  const rows = useRef(new Map<string, HTMLLIElement>());
  const cursor = useRef(0);
  const loadingRef = useRef(false);

  const load = useCallback(async (reset = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true); setError("");
    try {
      const afterSequence = reset ? 0 : cursor.current;
      let response = await request(`/api/rooms/${code}/timeline?afterSequence=${afterSequence}&limit=100`);
      let payload = await response.json().catch(() => ({})) as { kind?: string; items?: TimelineItem[]; hasMore?: boolean };
      if (!response.ok) throw new Error(`Timeline failed (${response.status})`);
      if (payload.kind === "repair") {
        await onRepair(true);
        setInfo(t("timelineRepair"));cursor.current=0;setItems([]);
        response=await request(`/api/rooms/${code}/timeline?afterSequence=0&limit=100`);
        payload=await response.json().catch(()=>({})) as {kind?:string;items?:TimelineItem[];hasMore?:boolean};
        if(!response.ok||payload.kind!=="events")throw new Error(t("timelineLoadError"));
        reset=true;
      }
      const received=payload.items ?? [];
      setItems((current) => reset ? received : [...current, ...received]);
      cursor.current=received.at(-1)?.sequence ?? (reset ? 0 : cursor.current);
      setHasMore(Boolean(payload.hasMore));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("timelineLoadError")); }
    finally { loadingRef.current=false; setLoading(false); }
  }, [code, onRepair, request, t]);

  useEffect(() => { cursor.current=0;setItems([]);void load(true); }, [load]);
  useEffect(() => { if(latestSequence>cursor.current&&!hasMore)void load(false); }, [hasMore,latestSequence,load]);

  function focusCause(item: TimelineItem) {
    const causeId = item.cause?.id ?? item.causeEventId;
    if (!causeId) return;
    rows.current.get(causeId)?.focus({ preventScroll: false });
    const cause=item.cause;setAnnouncement(cause?`${t("timelineCause")} #${cause.sequence}`:t("timelineCause"));
  }

  function summary(item:TimelineItem){
    const args=item.summaryArgs??{};
    if(item.type==="movement.intent_created")return item.targetMember?.displayName?(locale==="ko"?`@${item.targetMember.displayName}${t("timelineMovedToward")}`:`${t("timelineMovedToward")} @${item.targetMember.displayName}`):t("timelineEventMovement");
    if(item.type==="artifact.revision_submitted")return `${t("artifactRevisionHeading")} ${String(args.revisionNumber??"")}`.trim();
    if(item.type==="artifact.review_recorded")return `${t("artifactReviewHeading")} · ${String(args.decision??"")}`;
    if(item.type==="artifact.publication_decided")return `${t("artifactPublicationHeading")} · ${String(args.decision??"")}`;
    if(item.type==="task.transitioned")return `${String(args.fromState??"")} → ${String(args.toState??"")}`;
    return item.target.label||t(eventLabelKey(item.type));
  }

  return <article className="live-card causal-timeline" data-testid="causal-timeline">
    <header><div><h3>{t("timelineHeading")}</h3><p>{t("timelineBody")}</p></div><span>{items.length}</span></header>
    {info&&<p className="live-notice" role="status">{info}</p>}<p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    {error && <div className="timeline-error"><p className="live-error" role="alert">{error}</p><button type="button" onClick={() => void load(items.length===0)}>{t("timelineRetry")}</button></div>}
    {loading && !items.length ? <div className="timeline-loading" aria-label={t("timelineLoading")}>{[0, 1, 2].map((row) => <span key={row} />)}</div>
      : items.length ? <ol className="timeline-list">{items.map((item) => {
        const cause = item.cause ?? items.find((candidate) => candidate.id === item.causeEventId);
        return <li key={item.id} ref={(node) => { if (node) rows.current.set(item.id, node); else rows.current.delete(item.id); }} tabIndex={-1} data-testid="timeline-row">
          <header><b>#{item.sequence}</b><span>{t(eventLabelKey(item.type))}</span><time>{new Date(item.createdAt).toLocaleString(locale === "ko" ? "ko-KR" : "en-US")}</time></header>
          <p><b>{t("timelineActor")}</b> {item.actor?.displayName || t("timelineSystem")} · <b>{t("timelineTarget")}</b> {item.target.label || item.target.id}</p>
          <p>{summary(item)}</p>
          {item.body !== undefined && <blockquote><em>{item.speechKind || t("timelineSpeech")}</em><span>{item.body}</span></blockquote>}
          {item.correlationId && <small>{t("timelineCorrelation")} {item.correlationId}</small>}
          {item.target.kind==="artifact"&&<a href={`#artifact-revision-${item.target.id}`}>{t("timelineExactRevision")}</a>}
          {cause && <button type="button" onClick={() => focusCause(item)} aria-label={`${t("timelineCause")} #${cause.sequence} ${t("timelineView")}`}>{t("timelineCause")} #{cause.sequence} {t("timelineView")}</button>}
        </li>;
      })}</ol> : <div className="panel-empty"><h4>{t("timelineEmptyHeading")}</h4><p>{t("timelineEmptyBody")}</p></div>}
    {hasMore && <button className="load-more" type="button" disabled={loading} onClick={() => void load(false)}>{loading ? t("timelineLoading") : t("timelineLoadMore")}</button>}
  </article>;
}
