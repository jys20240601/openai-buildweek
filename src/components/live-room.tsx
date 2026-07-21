"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clientId } from "@/lib/client-id";
import { AuditPanel } from "@/components/audit-panel";
import { CredentialPanel } from "@/components/credential-panel";
import { useLocale } from "@/components/locale-provider";
import type { MessageKey } from "@/lib/i18n";
import type { CollaborationProjection } from "@/lib/collab-projection";

export type AgentState = "idle" | "working" | "researching" | "meeting" | "error" | "done";
export type PresencePosition = { x: number; y: number };
export type CharacterCall = { id: string; sourceId: string; targetId: string };
export type CharacterSpeech = { id: string; memberId: string; body: string };
export type LiveMember = { id: string; displayName: string; role?: string; agentLabel: string; online: boolean; state: AgentState; detail?: string; position?: PresencePosition | null };
export type LiveRoomView = { connected: boolean; members: LiveMember[]; projection?: CollaborationProjection; meId?: string; code?: string; title?: string; isHost?: boolean; call?: CharacterCall; speech?: CharacterSpeech };
type GitHubUser = { id:string; login:string; displayName:string };
type Session = { code: string; token: string; userId:string; name: string; agentLabel: string };
type PendingSession = Session & { pending: true };
type Member = { id: string; displayName: string; role?: string; agentLabel?: string; agentState?: AgentState; agentDetail?: string; position?: PresencePosition | null; online?: boolean; lastSeenAt?: string };
type PresenceEvent = { memberId: string; state?: AgentState; detail?: string; position?: PresencePosition | null; lastSeenAt: string };
type SpeechKind = "start" | "role" | "question" | "handoff" | "review" | "blocker" | "terminal";
type Message = { id: string; body: string; authorName?: string; displayName?: string; memberId?: string; createdAt?: string; speechKind?: SpeechKind | null };
type TaskState = "queued" | "in_progress" | "submitted" | "approved" | "rejected" | "cancelled";
type Task = {
  id: string;
  ownerMemberId: string;
  assignedMemberId: string;
  title: string;
  acceptanceCriteria: string;
  body: string;
  dependencyIds: string[];
  requiredWeight: number;
  status: TaskState;
  version: number;
  terminalReason: string | null;
  allowedActions: TaskState[];
};
type Artifact = { id: string; memberId?: string; authorName?: string; taskId?: string; fileName: string; mediaType?: string; byteSize?: number; status?: string; approved?: boolean; reviewStatus?: string; reviewNote?: string; version: number };
type JoinRequest = { id: string; displayName: string; agentLabel: string; createdAt?: string };
type Room = { code: string; title: string; hostMemberId: string; latestSequence?:number;me?: Member; members: Member[]; messages: Message[]; tasks: Task[]; artifacts: Artifact[]; joinRequests?: JoinRequest[]; projection?: CollaborationProjection };
export type RunState = "queued" | "claimed" | "running" | "blocked" | "reviewing" | "done" | "cancelled" | "failed" | "expired" | "offline";
type RunAction = "cancel" | "retry" | "revoke";
type AgentRun = {
  id: string;
  memberId: string;
  state: RunState;
  version: number;
  fenceGeneration: number;
  leaseHealth?: string;
  terminalReason: string | null;
  taskId: string | null;
  causeEventId: string | null;
  cause?: { eventId?: string | null; taskId?: string | null; title?: string | null };
  lease?: { expiresAt: string; health: string };
  lastEvent?: { type: string; sequence: number; createdAt: string } | null;
  allowedActions: string[];
  member?: { id: string; displayName: string };
};
type AgentPresence = "waiting" | "working" | "stale" | "disconnected" | "failed" | "completed";
type AgentProjection = {
  memberId: string;
  displayName: string;
  role: string;
  claimedLabel: string;
  connected: boolean;
  agentPresence: AgentPresence;
  runtimeVerified: boolean;
  runtime: { name: string; version: string } | null;
  modelPolicyLabel: string;
  capabilities: string[];
  lastActivityAt: string | null;
  preflight?: { codexAvailable: boolean; nodeSupported: boolean; loginPresent: boolean; connectorSupported: boolean };
};
type WorkspaceConsent = { granted: boolean; workspaceLabel?: string; grantedAt?: string; capabilityExpiresAt?: string };
type RoleContractState = "negotiating" | "proposed" | "ratified" | "abandoned";
type RoleProposal = { id: string; proposerMemberId: string; ownerMemberId: string; role: string; taskTitle: string; acceptanceCriteria: string; turnIndex: number };
type RoleContract = {
  id: string;
  state: RoleContractState;
  version: number;
  turnsUsed: number;
  maxTurns: number;
  proposals: RoleProposal[];
  terminalReason: string | null;
  allowedActions: string[];
  ratifiedRoles?: Array<{ ownerMemberId: string; role: string }>;
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const AI_MODELS = ["Codex","Claude","ChatGPT","Gemini","Cursor"];
const PARTICIPANT_MOLES = ["orange-lamp", "bandana", "green-scarf", "headphones"];

function moleAvatar(member: Member) {
  let value = 0;
  for (const char of member.id) value = (value * 31 + char.charCodeAt(0)) | 0;
  const variant = member.role === "host" ? "yellow-helmet" : PARTICIPANT_MOLES[Math.abs(value) % PARTICIPANT_MOLES.length];
  return `/assets/agents/wedig-office-moles-v1/${variant}.png`;
}

class ApiError extends Error {
  status: number;
  errorCode: string;
  constructor(message: string, status: number, errorCode = "REQUEST_FAILED") {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
  }
}

async function json(response: Response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(payload.error || payload.message || `요청 실패 (${response.status})`, response.status, payload.errorCode);
  return payload;
}

function errorText(error: unknown) { return error instanceof Error ? error.message : "요청을 처리하지 못했습니다."; }

const TASK_ACTION_LABEL: Record<TaskState, string> = {
  queued: "대기열로 이동",
  in_progress: "작업 시작",
  submitted: "검토 요청",
  approved: "작업 승인",
  rejected: "작업 반려",
  cancelled: "작업 취소",
};
const RUN_STATE_KEY: Record<RunState, MessageKey> = {
  queued: "runStateQueued", claimed: "runStateClaimed", running: "runStateRunning", blocked: "runStateBlocked", reviewing: "runStateReviewing",
  done: "runStateDone", cancelled: "runStateCancelled", failed: "runStateFailed", expired: "runStateExpired", offline: "runStateOffline",
};
const RUN_LEASE_KEY: Record<string, MessageKey> = {
  active: "runLeaseActive", expired: "runLeaseExpired", inactive: "runLeaseInactive", unclaimed: "runLeaseUnclaimed",
};
// Terminal reasons are a closed server allowlist; anything outside it renders as unavailable rather than raw text.
const RUN_REASON_KEY: Record<string, MessageKey> = {
  completed: "runReasonCompleted", host_cancelled: "runReasonHostCancelled", connector_release: "runReasonConnectorRelease",
  execution_failed: "runReasonExecutionFailed", lease_expired: "runReasonLeaseExpired", member_removed: "runReasonMemberRemoved",
  credential_revoked: "runReasonCredentialRevoked", turn_budget_exhausted: "runReasonTurnBudget", time_budget_exhausted: "runReasonTimeBudget",
  tool_budget_exhausted: "runReasonToolBudget", retry_budget_exhausted: "runReasonRetryBudget", revision_budget_exhausted: "runReasonRevisionBudget",
  causation_depth_exceeded: "runReasonCausationDepth",
};
const TERMINAL_RUN_STATES = new Set<RunState>(["done", "cancelled", "failed", "expired", "offline"]);
const runLeaseHealth = (run: AgentRun) => run.lease?.health ?? run.leaseHealth ?? "inactive";
const shortId = (value: string) => value.length > 16 ? `${value.slice(0, 12)}…` : value;

const PRESENCE_OFFICE_STATE: Record<AgentPresence, AgentState> = {
  waiting: "idle",
  working: "working",
  stale: "idle",
  disconnected: "idle",
  failed: "error",
  completed: "done",
};
const PRESENCE_LABEL_KEY: Record<AgentPresence, MessageKey> = {
  waiting: "presenceWaiting",
  working: "presenceWorking",
  stale: "presenceStale",
  disconnected: "presenceDisconnected",
  failed: "presenceFailed",
  completed: "presenceCompleted",
};
const CAPABILITY_LABEL_KEY: Record<string, MessageKey> = {
  speak: "capabilitySpeak",
  accept_work: "capabilityAcceptWork",
  submit_artifact: "capabilitySubmitArtifact",
  offer_review: "capabilityOfferReview",
};
const PREFLIGHT_REMEDIATION: Record<"codexAvailable" | "nodeSupported" | "loginPresent", MessageKey> = {
  codexAvailable: "preflightRemedyCodex",
  nodeSupported: "preflightRemedyNode",
  loginPresent: "preflightRemedyLogin",
};
const SPEECH_LABEL_KEY: Record<SpeechKind, MessageKey> = {
  start: "speechStart",
  role: "speechRole",
  question: "speechQuestion",
  handoff: "speechHandoff",
  review: "speechReview",
  blocker: "speechBlocker",
  terminal: "speechTerminal",
};
const ROLE_STATE_LABEL_KEY: Record<RoleContractState, MessageKey> = {
  negotiating: "roleNegotiating",
  proposed: "roleProposed",
  ratified: "roleRatified",
  abandoned: "roleAbandoned",
};
const RUN_ACTION_LABEL_KEY: Record<RunAction, MessageKey> = { cancel: "runStop", retry: "runRetry", revoke: "runRevoke" };
const RUN_ACTION_CONFIRM_KEY: Record<RunAction, MessageKey> = { cancel: "runStopConfirm", retry: "runRetryConfirm", revoke: "runRevokeConfirm" };
const RUN_ACTION_ACCEPT_KEY: Record<RunAction, MessageKey> = { cancel: "runStopConfirmAction", retry: "runRetry", revoke: "runRevoke" };

const GATE_LABEL: Record<string, string> = {
  required_tasks: "필수 작업",
  required_artifact: "작업물",
  independent_review: "독립 검토",
  host_publication: "호스트 게시 승인",
};

function fileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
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

export function LiveRoom({ postSlug, postTitle, onRoomChange, presencePosition }: { postSlug: string; postTitle: string; onRoomChange: (room: LiveRoomView) => void; presencePosition?: PresencePosition }) {
  const { t, locale }=useLocale();
  const [session, setSession] = useState<Session | null>(null);
  const [pendingSession, setPendingSession] = useState<PendingSession | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [authUser,setAuthUser]=useState<GitHubUser|null>();
  const [hydrated, setHydrated] = useState(false);
  const [connection, setConnection] = useState<"connecting" | "online" | "retrying" | "repairing">("connecting");
  const [lastSync, setLastSync] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [denied, setDenied] = useState("");
  const [initialRoomLoading, setInitialRoomLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState("");
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [artifactFile, setArtifactFile] = useState<File | null>(null);
  const [artifactText, setArtifactText] = useState("");
  const [artifactReviewNotes, setArtifactReviewNotes] = useState<Record<string, string>>({});
  const [taskReasons, setTaskReasons] = useState<Record<string, string>>({});
  const [selectedModels,setSelectedModels] = useState(["Codex"]);
  const [runs,setRuns] = useState<AgentRun[] | null>(null);
  const [runsError,setRunsError] = useState("");
  const [runNotice,setRunNotice] = useState("");
  const [runPending,setRunPending] = useState("");
  const [runConfirm,setRunConfirm] = useState<{ run: AgentRun; action: RunAction } | null>(null);
  const [agents,setAgents] = useState<AgentProjection[] | null>(null);
  const [agentsError,setAgentsError] = useState("");
  const [consent,setConsent] = useState<WorkspaceConsent | null>(null);
  const [consentError,setConsentError] = useState("");
  const [consentOpen,setConsentOpen] = useState(false);
  const [consentChecked,setConsentChecked] = useState(false);
  const [workspaceLabel,setWorkspaceLabel] = useState("");
  const [workspaceCapability,setWorkspaceCapability] = useState("");
  const [revokeConsentOpen,setRevokeConsentOpen] = useState(false);
  const [roleContract,setRoleContract] = useState<RoleContract | null>();
  const [roleError,setRoleError] = useState("");
  const [rolePending,setRolePending] = useState("");
  const runsController = useRef<AbortController | null>(null);
  const agentsController = useRef<AbortController | null>(null);
  const consentController = useRef<AbortController | null>(null);
  const roleController = useRef<AbortController | null>(null);
  const agentsRef = useRef<AgentProjection[]>([]);
  const runConfirmHeading = useRef<HTMLHeadingElement>(null);
  const runTrigger = useRef<HTMLButtonElement | null>(null);
  const consentHeading = useRef<HTMLHeadingElement>(null);
  const consentTrigger = useRef<HTMLButtonElement>(null);
  const revokeConsentHeading = useRef<HTMLHeadingElement>(null);
  const revokeConsentTrigger = useRef<HTMLButtonElement>(null);
  const syncing = useRef<Promise<void> | null>(null);
  const roomRef = useRef<Room | null>(null);
  const authorizedRoom = useRef(false);
  const repairing = useRef(false);
  const presenceQueue = useRef<PresencePosition | undefined>(undefined);
  const presenceSending = useRef(false);
  const presenceTimer = useRef<number | undefined>(undefined);
  const lastPresenceSent = useRef(0);
  const mentionOperation = useRef<{signature:string;commandId:string}|null>(null);
  const artifactOperation = useRef<{signature:string;idempotencyKey:string;fileName:string}|null>(null);
  const appliedCursor=useRef(0);
  const storageKey = `opencollab:live-room:${postSlug}`;
  const consentStorageKey = session?.code ? `wedig:workspace-consent:${session.code}` : "";

  useEffect(() => {
    let stored:Session & {pending?:boolean}|undefined;
    const storedRaw = localStorage.getItem(storageKey);
    if (storedRaw) {
      try {
        stored=JSON.parse(storedRaw) as Session & {pending?:boolean};
      } catch { localStorage.removeItem(storageKey); }
    }
    const controller=new AbortController();
    void fetch("/api/auth/me",{cache:"no-store",credentials:"same-origin",signal:controller.signal}).then(async(response)=>{
      if(response.status===401)return null;if(!response.ok)throw new Error(`AUTH_ME_${response.status}`);
      return ((await response.json()) as {user:GitHubUser}).user;
    }).then((user)=>{
      setAuthUser(user);
      if(user&&stored?.code&&stored.token&&stored.name&&stored.userId===user.id){
        const normalized={...stored,agentLabel:stored.agentLabel||"Codex"};
        if(stored.pending)setPendingSession(normalized as PendingSession);else{setSession(normalized);setInitialRoomLoading(true);}
      }else if(localStorage.getItem(storageKey)===storedRaw)localStorage.removeItem(storageKey);
      setHydrated(true);
    }).catch((cause:unknown)=>{if((cause as {name?:string}).name!=="AbortError"){setAuthUser(null);setHydrated(true);}});
    return()=>controller.abort();
  }, [storageKey]);

  const request = useCallback(async (path: string, init?: RequestInit) => {
    if (!session) throw new Error("먼저 라이브 룸에 참가해 주세요.");
    const method=(init?.method||"GET").toUpperCase();
    if(repairing.current&&!['GET','HEAD'].includes(method))throw new Error(t("replayRepairing"));
    let token=session.token;
    try { const stored=JSON.parse(localStorage.getItem(storageKey)||"{}") as Partial<Session>; if(stored.code===session.code&&stored.token)token=stored.token; } catch {}
    return fetch(path, { ...init, headers: { Authorization: `Bearer ${token}`, ...init?.headers } });
  }, [session,storageKey,t]);

  useEffect(()=>{repairing.current=connection==="repairing";},[connection]);

  const projectRoom = useCallback((next: Room) => {
    // The server already performs lease and staleness comparisons. This client only maps its single
    // projected presence value; a transient working claim never reaches the working office state.
    const members = (next.members ?? []).map((member): LiveMember => ({
      id: member.id, displayName: member.displayName, role: member.role, agentLabel: member.agentLabel || "AI",
      // A resident connector can disconnect while its human owner is still present in the room.
      // Keep the mole's visibility on the room heartbeat; agentPresence owns only the agent state.
      online: member.online !== false,
      state: (() => {
        const projected = agentsRef.current.find((agent) => agent.memberId === member.id)?.agentPresence;
        if (projected) return PRESENCE_OFFICE_STATE[projected];
        return member.agentState && member.agentState !== "idle" && member.agentState !== "working" ? member.agentState : "idle";
      })(),
      detail: member.agentDetail, position: member.position,
    }));
    const me = next.me ?? (next.members ?? []).find((member) => member.displayName === session?.name);
    let call: CharacterCall | undefined;
    for (let index = (next.messages ?? []).length - 1; index >= 0 && !call; index--) {
      const message = next.messages[index];
      if (!message.memberId) continue;
      const target = [...members].filter((member) => member.id !== message.memberId).sort((a, b) => b.displayName.length - a.displayName.length).find((member) => message.body.includes(`@${member.displayName}`));
      if (target) call = { id: message.id, sourceId: message.memberId, targetId: target.id };
    }
    const latestMessage = next.messages?.at(-1);
    const speech = latestMessage?.memberId ? { id: latestMessage.id, memberId: latestMessage.memberId, body: latestMessage.body } : undefined;
    onRoomChange({ connected: true, members, projection: next.projection, meId: me?.id, code: next.code, title: next.title, isHost: me?.role === "host" || me?.id === next.hostMemberId, call, speech });
  }, [onRoomChange, session?.name]);

  const applyRoom = useCallback((next: Room) => { authorizedRoom.current = true; roomRef.current = next; setRoom(next); setDenied(""); setInitialRoomLoading(false); projectRoom(next);if(Number.isSafeInteger(next.latestSequence))appliedCursor.current=Number(next.latestSequence); }, [projectRoom]);
  const clearProtected = useCallback((message: string) => {
    roomRef.current = null;
    presenceQueue.current = undefined;
    agentsRef.current = [];
    setRoom(null);
    setAgents(null);
    setConsent(null);
    setRoleContract(undefined);
    setWorkspaceCapability("");
    setSession(null);
    setPendingSession(null);
    setDenied(message);
    setConnection("retrying");
    localStorage.removeItem(storageKey);
    if (consentStorageKey) sessionStorage.removeItem(consentStorageKey);
    onRoomChange({ connected: false, members: [] });
  }, [consentStorageKey, onRoomChange, storageKey]);
  const restoreSession = useCallback(async () => {
    if (!authUser || !session) return false;
    const response = await fetch(`/api/posts/${encodeURIComponent(postSlug)}/room/join`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentLabel: session.agentLabel || "Codex" }) });
    if (response.status === 401) {
      localStorage.removeItem(storageKey); setSession(null); setRoom(null); setAuthUser(null); onRoomChange({ connected: false, members: [] }); return false;
    }
    const payload = await json(response), next = { code:String(payload.room.code),token:String(payload.token),userId:authUser.id,name:authUser.displayName||authUser.login,agentLabel:session.agentLabel||"Codex" };
    if (payload.status === "pending") {
      const pending={...next,pending:true as const};localStorage.setItem(storageKey,JSON.stringify(pending));setSession(null);setRoom(null);setPendingSession(pending);onRoomChange({connected:false,members:[]});
    } else {
      localStorage.setItem(storageKey,JSON.stringify(next));setSession(next);applyRoom(payload.room as Room);setConnection("online");setLastSync(new Date().toLocaleTimeString("ko-KR"));setError("");
    }
    return true;
  }, [applyRoom,authUser,onRoomChange,postSlug,session,storageKey]);
  const applyPresence = useCallback((event: PresenceEvent) => {
    const current = roomRef.current;
    if (!current || event.memberId === current.me?.id) return;
    const next = { ...current, members: (current.members ?? []).map((member) => member.id === event.memberId ? {
      ...member, position: event.position === undefined ? member.position : event.position,
      agentState: event.state ?? member.agentState, agentDetail: event.detail ?? member.agentDetail, online: true, lastSeenAt: event.lastSeenAt,
    } : member) };
    roomRef.current = next; setRoom(next); projectRoom(next);
  }, [projectRoom]);

  useEffect(() => {
    if (!pendingSession) return;
    let stopped = false;
    const check = async () => {
      try {
        const payload = await json(await fetch(`/api/posts/${encodeURIComponent(postSlug)}/room/status`, { headers: { Authorization: `Bearer ${pendingSession.token}` } }));
        if (stopped) return;
        if (payload.status === "approved" && payload.room) {
          const next: Session = { code:payload.room.code,token:pendingSession.token,userId:pendingSession.userId,name:pendingSession.name,agentLabel:pendingSession.agentLabel };
          localStorage.setItem(storageKey,JSON.stringify(next));setPendingSession(null);setSession(next);applyRoom(payload.room);setError("");
        } else if (payload.status === "rejected") {
          localStorage.removeItem(storageKey);setPendingSession(null);setError("호스트가 참여 요청을 거절했습니다.");
        }
      } catch (cause) { if (!stopped) setError(errorText(cause)); }
    };
    void check();const timer=window.setInterval(check,1_000);return()=>{stopped=true;window.clearInterval(timer);};
  }, [applyRoom,pendingSession,postSlug,storageKey]);

  const sync = useCallback(async (fresh = false) => {
    if (!session) return;
    if (syncing.current) {
      await syncing.current;
      if (!fresh) return;
    }
    const run = (async () => {
      try {
        const response=await request(`/api/rooms/${encodeURIComponent(session.code)}`,{signal:AbortSignal.timeout(5_000)});
        if(response.status===401){
          if(!authorizedRoom.current&&!roomRef.current&&await restoreSession())return;
          clearProtected("이 연결의 권한이 만료되었거나 해제되었습니다.");
          return;
        }
        if(response.status===403){clearProtected("이 작업실을 볼 권한이 없습니다.");return;}
        const payload = await json(response);
        applyRoom(payload.room ?? payload);
        setConnection("online"); setLastSync(new Date().toLocaleTimeString("ko-KR")); setError("");
      } catch (cause) {
        if(cause instanceof ApiError&&(cause.status===401||cause.status===403))clearProtected(cause.status===401?"이 연결의 권한이 만료되었거나 해제되었습니다.":"이 작업실을 볼 권한이 없습니다.");
        else { setConnection("retrying"); setError("연결이 불안정합니다. 입력 내용은 보관했어요. 다시 시도해 주세요."); }
      } finally { setInitialRoomLoading(false); }
    })();
    syncing.current = run;
    try { await run; }
    finally { if (syncing.current === run) syncing.current = null; }
  }, [applyRoom, clearProtected, request, restoreSession, session]);

  const loadRuns = useCallback(async () => {
    if (!session || runsController.current) return;
    const controller = new AbortController(); runsController.current = controller;
    try {
      const response = await request(`/api/rooms/${encodeURIComponent(session.code)}/runs?limit=50`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]) });
      if (response.status === 401 || response.status === 403) { setRuns(null); return; }
      if (!response.ok) throw new Error("RUNS_UNAVAILABLE");
      const payload = await response.json() as { runs?: AgentRun[] };
      const next = payload.runs ?? [];
      setRuns(next); setRunsError("");
    } catch (cause) {
      if ((cause as { name?: string }).name !== "AbortError") setRunsError(t("runLoadError"));
    } finally { if (runsController.current === controller) runsController.current = null; }
  }, [request, session, t]);

  const loadAgents = useCallback(async () => {
    if (!session || agentsController.current) return;
    const controller = new AbortController(); agentsController.current = controller;
    try {
      const response = await request(`/api/rooms/${encodeURIComponent(session.code)}/connector`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]) });
      if (response.status === 401 || response.status === 403) { clearProtected(response.status===401?"이 연결의 권한이 만료되었거나 해제되었습니다.":"이 작업실을 볼 권한이 없습니다."); return; }
      if (!response.ok) throw new Error("IDENTITY_UNAVAILABLE");
      const payload = await response.json() as { agents?: AgentProjection[] };
      const next = payload.agents ?? [];
      agentsRef.current = next;
      setAgents(next);
      setAgentsError("");
      if (roomRef.current) projectRoom(roomRef.current);
    } catch (cause) {
      if ((cause as { name?: string }).name !== "AbortError") setAgentsError(t("identityLoadError"));
    } finally { if (agentsController.current === controller) agentsController.current = null; }
  }, [clearProtected, projectRoom, request, session, t]);

  const loadConsent = useCallback(async () => {
    if (!session || consentController.current) return;
    const controller = new AbortController(); consentController.current = controller;
    try {
      const response = await request(`/api/rooms/${encodeURIComponent(session.code)}/workspace-consent`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]) });
      if (response.status === 401 || response.status === 403) { clearProtected(response.status===401?"이 연결의 권한이 만료되었거나 해제되었습니다.":"이 작업실을 볼 권한이 없습니다."); return; }
      if (!response.ok) throw new Error("CONSENT_UNAVAILABLE");
      const payload = await response.json() as { consent?: WorkspaceConsent };
      const next = payload.consent ?? { granted: false };
      setConsent(next);
      setWorkspaceLabel(next.workspaceLabel ?? "");
      setConsentError("");
      if (!next.granted) {
        if (consentStorageKey) sessionStorage.removeItem(consentStorageKey);
        setWorkspaceCapability("");
        setConsentOpen(true);
      }
    } catch (cause) {
      if ((cause as { name?: string }).name !== "AbortError") { setConsentError(t("consentLoadError")); setConsentOpen(true); }
    } finally { if (consentController.current === controller) consentController.current = null; }
  }, [clearProtected, consentStorageKey, request, session, t]);

  const loadRoleContract = useCallback(async () => {
    if (!session || roleController.current) return;
    const controller = new AbortController(); roleController.current = controller;
    try {
      const response = await request(`/api/rooms/${encodeURIComponent(session.code)}/role-contract`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]) });
      if (response.status === 401 || response.status === 403) { clearProtected(response.status===401?"이 연결의 권한이 만료되었거나 해제되었습니다.":"이 작업실을 볼 권한이 없습니다."); return; }
      if (!response.ok) throw new Error("ROLE_CONTRACT_UNAVAILABLE");
      const payload = await response.json() as { contract?: RoleContract | null };
      setRoleContract(payload.contract ?? null);
      setRoleError("");
    } catch (cause) {
      if ((cause as { name?: string }).name !== "AbortError") setRoleError(t("roleLoadError"));
    } finally { if (roleController.current === controller) roleController.current = null; }
  }, [clearProtected, request, session, t]);

  useEffect(() => {
    if (!session) return;
    void loadRuns();
    const timer = window.setInterval(() => void loadRuns(), 1_000);
    return () => { window.clearInterval(timer); runsController.current?.abort(); runsController.current = null; };
  }, [loadRuns, session]);

  useEffect(() => {
    if (!session) return;
    void loadAgents();
    const timer = window.setInterval(() => void loadAgents(), 1_000);
    return () => { window.clearInterval(timer); agentsController.current?.abort(); agentsController.current = null; };
  }, [loadAgents, session]);

  useEffect(() => {
    if (!session) return;
    if (consentStorageKey) {
      const saved = sessionStorage.getItem(consentStorageKey) ?? "";
      if (/^ocw_[A-Za-z0-9_-]{43}$/.test(saved)) setWorkspaceCapability(saved);
    }
    void loadConsent();
    return () => { consentController.current?.abort(); consentController.current = null; };
  }, [consentStorageKey, loadConsent, session]);

  useEffect(() => {
    if (!session) return;
    void loadRoleContract();
    const timer = window.setInterval(() => void loadRoleContract(), 1_000);
    return () => { window.clearInterval(timer); roleController.current?.abort(); roleController.current = null; };
  }, [loadRoleContract, session]);

  useEffect(() => { if (runConfirm) runConfirmHeading.current?.focus(); }, [runConfirm]);
  useEffect(() => {
    if (!consentOpen) return;
    const frame = window.requestAnimationFrame(() => consentHeading.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [consent, consentError, consentOpen]);
  useEffect(() => { if (revokeConsentOpen) revokeConsentHeading.current?.focus(); }, [revokeConsentOpen]);
  useEffect(() => {
    if (!consentOpen) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") closeConsent(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  });

  const flushPresence = useCallback(async () => {
    if (!session || presenceSending.current || !presenceQueue.current) return;
    const wait = 160 - (Date.now() - lastPresenceSent.current);
    if (wait > 0) {
      if (!presenceTimer.current) presenceTimer.current = window.setTimeout(() => { presenceTimer.current = undefined; void flushPresence(); }, wait);
      return;
    }
    const position = presenceQueue.current; presenceQueue.current = undefined; presenceSending.current = true; lastPresenceSent.current = Date.now();
    try {
      const response = await request(`/api/rooms/${encodeURIComponent(session.code)}/heartbeat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ position,commandId:clientId() }) });
      if (response.status !== 429) await json(response);
    } catch {} finally { presenceSending.current = false; if (presenceQueue.current) void flushPresence(); }
  }, [request, session]);

  useEffect(() => {
    if (!session || !presencePosition) return;
    presenceQueue.current = presencePosition; void flushPresence();
  }, [flushPresence, presencePosition, session]);

  useEffect(() => () => { if (presenceTimer.current) window.clearTimeout(presenceTimer.current); }, []);

  useEffect(() => {
    if (!session) return;
    let stopped=false,timer:number|undefined,delay=15_000;void sync();
    const reconcile=async()=>{await sync();if(stopped)return;timer=window.setTimeout(reconcile,delay);delay=Math.min(120_000,delay*2);};timer=window.setTimeout(reconcile,delay);
    return () => {stopped=true;if(timer)window.clearTimeout(timer);};
  }, [session, sync]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const run = async () => {
      let retry = 500;
      while (!controller.signal.aborted) {
        try {
          const response = await request(`/api/rooms/${encodeURIComponent(session.code)}/events?after=${appliedCursor.current}`, { signal: controller.signal, headers: { Accept: "text/event-stream","Last-Event-ID":String(appliedCursor.current) } });
          if(response.status===401||response.status===403){clearProtected(response.status===401?"연결 권한이 만료되었거나 해제되었습니다.":"이 작업실을 볼 권한이 없습니다.");break;}
          if(response.headers.get("content-type")?.includes("application/json")){
            const repair=await response.json() as {kind?:string;cursor?:number;snapshot?:Room};if(repair.kind!=="repair"||!repair.snapshot)throw new Error("REPAIR_FAILED");setConnection("repairing");applyRoom(repair.snapshot);appliedCursor.current=Number(repair.cursor||repair.snapshot.latestSequence||0);setNotice(t("replayRepaired"));setConnection("online");continue;
          }
          if (!response.ok || !response.body) throw new Error("EVENT_STREAM_FAILED");
          setConnection("online"); retry = 500;
          const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = "";
          while (!controller.signal.aborted) {
            const chunk = await reader.read(); if (chunk.done) break;
            buffer += decoder.decode(chunk.value, { stream: true });
            const frames = buffer.split("\n\n"); buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const lines=frame.split("\n"),event=lines.find((line)=>line.startsWith("event: "))?.slice(7),data=lines.find((line) => line.startsWith("data: "))?.slice(6),id=Number(lines.find((line)=>line.startsWith("id: "))?.slice(4));
              if(event==="presence"&&data)applyPresence(JSON.parse(data) as PresenceEvent);
              else if(event==="room"&&data&&Number.isSafeInteger(id)&&id>appliedCursor.current){if(id!==appliedCursor.current+1)setConnection("repairing");await sync(true);}
            }
          }
        } catch { if (controller.signal.aborted) break; setConnection("retrying"); }
        if (!controller.signal.aborted) { await new Promise((resolve) => window.setTimeout(resolve, retry)); retry = Math.min(5_000, retry * 2); void sync(); }
      }
    };
    void run(); return () => controller.abort();
  }, [applyPresence,applyRoom,clearProtected,request,session,sync,t]);

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!authUser){setError("GitHub 로그인이 필요합니다.");return;}
    const name=authUser.displayName||authUser.login;
    const models=selectedModels.filter((model)=>AI_MODELS.includes(model));
    if(!models.length){setError("AI 모델을 하나 이상 선택하세요.");return;}
    const agentLabel = models.join(", ");
    setBusy(true); setError("");
    try {
      const payload = await json(await fetch(`/api/posts/${encodeURIComponent(postSlug)}/room/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({displayName:name,agentLabel}) }));
      const next = { code:String(payload.room.code),token:String(payload.token),userId:authUser.id,name,agentLabel };
      if(payload.status === "pending"){
        const pending={...next,pending:true as const};localStorage.setItem(storageKey,JSON.stringify(pending));setPendingSession(pending);
      }else{
        localStorage.setItem(storageKey,JSON.stringify(next));setSession(next);applyRoom(payload.room as Room);
      }
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function post(path: string, body: unknown, form?: HTMLFormElement) {
    setPendingAction(path); setError("");
    try {
      const input=body&&typeof body==="object"&&!Array.isArray(body)?{...body as Record<string,unknown>,commandId:(body as Record<string,unknown>).commandId||clientId()}:body;
      await json(await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
      form?.reset(); await sync();
    } catch (cause) { setError(errorText(cause)); }
    finally { setPendingAction(""); }
  }

  async function decideContract(decision: "ratify" | "reject") {
    if (!room || !roleContract || !roleContract.allowedActions.includes(decision)) return;
    setRolePending(decision); setRoleError("");
    try {
      const payload = await json(await request(`/api/rooms/${room.code}/role-contract`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contractId: roleContract.id, decision, expectedVersion: roleContract.version, commandId: clientId() }),
      })) as { contract?: RoleContract };
      if (payload.contract) setRoleContract(payload.contract);
      await sync();
      await loadRoleContract();
    } catch (cause) { setRoleError(errorText(cause)); }
    finally { setRolePending(""); }
  }

  async function createRoomTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!room)return;
    const form=event.currentTarget,data=new FormData(form),ownerMemberId=String(data.get("ownerMemberId")||"");
    setPendingAction("task:create");setError("");
    try{
      await json(await request(`/api/rooms/${room.code}/tasks`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        ownerMemberId,title:String(data.get("title")||""),acceptanceCriteria:String(data.get("acceptanceCriteria")||""),dependencyIds:[],requiredWeight:1,commandId:clientId(),
      })}));
      form.reset();await sync();
    }catch(cause){setError(errorText(cause));}
    finally{setPendingAction("");}
  }

  async function transitionRoomTask(task:Task,toState:TaskState){
    if(!room)return;
    const reasonRequired=toState==="cancelled"||toState==="rejected"||task.status==="submitted"&&toState==="in_progress";
    const reason=taskReasons[task.id]?.trim();
    if(reasonRequired&&!reason){setError("수정 요청, 반려, 취소에는 실제 사유를 입력하세요.");return;}
    const action=`task:${task.id}:${toState}`;setPendingAction(action);setError("");setNotice("");
    try{
      await json(await request(`/api/rooms/${room.code}/tasks/${task.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        toState,expectedVersion:task.version,commandId:clientId(),reason,
      })}));
      if(reasonRequired)setTaskReasons((current)=>({...current,[task.id]:""}));
      await sync();
    }catch(cause){
      if(cause instanceof ApiError&&cause.errorCode==="STALE_VERSION"){
        setNotice("다른 참여자가 먼저 변경했습니다. 최신 상태를 불러왔어요.");
        await sync();
      }else setError(errorText(cause));
    }finally{setPendingAction("");}
  }

  async function commandRun(run:AgentRun,action:RunAction){
    if(!room)return;
    setRunPending(run.id);setRunNotice("");setRunsError("");
    try{
      await json(await request(`/api/rooms/${room.code}/runs/${run.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action,expectedVersion:run.version,expectedFence:run.fenceGeneration,commandId:clientId(),
      })}));
      await loadRuns();
    }catch(cause){
      if(cause instanceof ApiError&&(cause.errorCode==="STALE_VERSION"||cause.errorCode==="FENCE_MISMATCH")){setRunNotice(t("runStale"));await loadRuns();}
      else setRunsError(errorText(cause));
    }finally{setRunPending("");}
  }

  function openRunConfirm(event:{currentTarget:HTMLButtonElement},run:AgentRun,action:RunAction){
    runTrigger.current=event.currentTarget;setRunConfirm({run,action});
  }

  function closeRunConfirm(){
    setRunConfirm(null);window.requestAnimationFrame(()=>runTrigger.current?.focus());
  }

  function acceptRunConfirm(){
    const target=runConfirm;if(!target)return;
    setRunConfirm(null);void commandRun(target.run,target.action);
  }

  async function removeMember(){
    if(!room||!removeTarget)return;
    const target=removeTarget;setPendingAction(`member:${target.id}`);setError("");
    try{
      await json(await request(`/api/rooms/${room.code}/members/${target.id}`,{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({commandId:clientId()})}));
      setRemoveTarget(null);await sync();
    }catch(cause){setError(errorText(cause));}
    finally{setPendingAction("");}
  }

  async function submitArtifact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!artifactFile && !artifactText.trim()) { setError("텍스트 또는 파일 작업물을 입력하세요."); return; }
    if (artifactFile && artifactFile.size > MAX_FILE_BYTES) { setError("파일은 최대 5MiB까지 올릴 수 있습니다."); return; }
    const fileMediaType = artifactFile ? acceptedMediaType(artifactFile) : undefined;
    if (artifactFile && !fileMediaType) { setError("txt, md, json, diff, patch, png, jpg, webp 파일만 올릴 수 있습니다."); return; }
    const data = new FormData(form);
    setBusy(true); setError("");setNotice("");
    try {
      const file = artifactFile;
      const taskId = String(data.get("taskId") || "") || undefined;
      const mediaType = file ? fileMediaType! : "text/plain";
      const encoding = file ? "base64" : "utf8";
      const content = file ? await fileAsBase64(file) : artifactText.trim();
      const signature = JSON.stringify({ taskId, sourceFileName: file?.name, mediaType, encoding, content });
      if (artifactOperation.current?.signature !== signature) {
        const idempotencyKey = clientId();
        artifactOperation.current = { signature, idempotencyKey, fileName: file?.name ?? `submission-${idempotencyKey}.txt` };
      }
      const operation = artifactOperation.current;
      const body = { taskId, fileName: operation.fileName, mediaType, encoding, content, idempotencyKey: operation.idempotencyKey };
      await json(await request(`/api/rooms/${room!.code}/artifacts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
      artifactOperation.current = null; form.reset(); setArtifactFile(null); setArtifactText(""); await sync(true);
    } catch (cause) { await sync(true); setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const message = String(new FormData(form).get("body") ?? "").trim();
    if (!message || !room) return;
    const broadcast = message.startsWith("@전체 ");
    const directTarget = [...members].sort((a, b) => b.displayName.length - a.displayName.length).find((member) => message.startsWith(`@${member.displayName} `));
    const targets = isHost ? broadcast ? members.filter((member) => member.id !== me?.id) : directTarget ? [directTarget] : [] : [];
    if (isHost && message.startsWith("@") && !targets.length) { setError("접속 중인 정확한 이름 또는 @전체를 입력하세요."); return; }
    const command = targets.length ? message.slice((broadcast ? "@전체 " : `@${directTarget!.displayName} `).length).trim() : "";
    if (targets.length && !command) { setError("이름 뒤에 작업 명령을 입력하세요."); return; }
    setBusy(true); setError("");setNotice("");
    try {
      if(targets.length){
        const signature=JSON.stringify({message,targetIds:targets.map((member)=>member.id)});
        if(mentionOperation.current?.signature!==signature)mentionOperation.current={signature,commandId:clientId()};
        await json(await request(`/api/rooms/${room.code}/mention-assignments`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
          body:message,commandId:mentionOperation.current.commandId,
          assignments:targets.map((member)=>({ownerMemberId:member.id,title:command.slice(0,120),acceptanceCriteria:command})),
        })}));
        mentionOperation.current=null;
      }else{
        mentionOperation.current=null;
        await json(await request(`/api/rooms/${room.code}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: message,commandId:clientId() }) }));
      }
      form.reset(); await sync();
    } catch (cause) { await sync();if(targets.length)setNotice(`명령 결과를 확인하지 못했습니다. 같은 내용을 다시 보내도 중복 배정되지 않습니다. (${errorText(cause)})`);else setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function download(artifact: Artifact) {
    setError("");
    try {
      const response = await request(`/api/rooms/${room!.code}/artifacts/${artifact.id}/download`);
      if (!response.ok) throw new Error(`다운로드 실패 (${response.status})`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a"); link.href = url; link.download = artifact.fileName; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) { setError(errorText(cause)); }
  }

  async function reviewRoomArtifact(artifact: Artifact, decision: "approved" | "rejected") {
    if (!room) return;
    const action = `artifact:${artifact.id}:${decision}`;
    setPendingAction(action); setError("");
    try {
      await json(await request(`/api/rooms/${room.code}/artifacts/${artifact.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: artifactReviewNotes[artifact.id]?.trim() || undefined, expectedVersion: artifact.version, commandId: clientId() }),
      }));
      await sync();
    } catch (cause) { setError(errorText(cause)); }
    finally { setPendingAction(""); }
  }

  async function copy(label: string, value: string) {
    try {
      let copied = false;
      if (navigator.clipboard?.writeText) try { await navigator.clipboard.writeText(value); copied = true; } catch {}
      if (!copied) {
        const area = document.createElement("textarea"); area.value = value; area.style.position = "fixed"; area.style.opacity = "0";
        document.body.append(area); area.select(); copied = document.execCommand("copy"); area.remove();
      }
      if (!copied) throw new Error();
      setCopied(label); window.setTimeout(() => setCopied(""), 1_500);
    } catch { setError("자동 복사가 막혔습니다. 위 명령을 직접 선택해 복사하세요."); }
  }

  function closeConsent() {
    setConsentOpen(false);
    setConsentChecked(false);
    window.requestAnimationFrame(() => consentTrigger.current?.focus());
  }

  async function grantConsent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !room || !consentChecked || !workspaceLabel.trim()) return;
    setBusy(true); setConsentError("");
    try {
      const payload = await json(await request(`/api/rooms/${room.code}/workspace-consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceLabel: workspaceLabel.trim(), commandId: clientId() }),
      })) as { consent?: WorkspaceConsent; capabilitySecret?: unknown };
      if (typeof payload.capabilitySecret !== "string" || !/^ocw_[A-Za-z0-9_-]{43}$/.test(payload.capabilitySecret)) throw new Error(t("consentLoadError"));
      const next = payload.consent ?? { granted: true, workspaceLabel: workspaceLabel.trim() };
      setConsent(next);
      setWorkspaceCapability(payload.capabilitySecret);
      if (consentStorageKey) sessionStorage.setItem(consentStorageKey, payload.capabilitySecret);
      closeConsent();
    } catch (cause) { setConsentError(errorText(cause)); }
    finally { setBusy(false); }
  }

  function openRevokeConsent(event: { currentTarget: HTMLButtonElement }) {
    revokeConsentTrigger.current = event.currentTarget;
    setRevokeConsentOpen(true);
  }

  function closeRevokeConsent() {
    setRevokeConsentOpen(false);
    window.requestAnimationFrame(() => revokeConsentTrigger.current?.focus());
  }

  async function revokeConsent() {
    if (!room) return;
    setBusy(true); setConsentError("");
    try {
      await json(await request(`/api/rooms/${room.code}/workspace-consent`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commandId: clientId() }),
      }));
      setConsent({ granted: false });
      setWorkspaceCapability("");
      setWorkspaceLabel("");
      if (consentStorageKey) sessionStorage.removeItem(consentStorageKey);
      setRevokeConsentOpen(false);
      setNotice(t("consentRevokeSuccess"));
      await loadAgents();
    } catch (cause) { setConsentError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function downloadConnector() {
    if (!session || !room || !origin || !consent?.granted || !workspaceCapability) return;
    setBusy(true); setError("");
    try {
      const payload=await json(await request(`/api/rooms/${room.code}/agent-launch`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({commandId:clientId()})})) as {launchCode?:unknown};
      if(typeof payload.launchCode!=="string"||!/^ocl_[A-Za-z0-9_-]{43}$/.test(payload.launchCode))throw new Error("AI 연결 코드를 만들지 못했습니다.");
      const protocol=origin.startsWith("https:")?'--proto "=https" ':"";
      const command = ["@echo off", "setlocal", "chcp 65001 >nul", "title WeDig Resident AI", `set "WEDIG_AGENT_LAUNCH=${payload.launchCode}"`, `set "WEDIG_ROOM_CODE=${room.code}"`, `set "WEDIG_ORIGIN=${origin}"`, `set "WEDIG_WORKSPACE_CONSENT=${workspaceCapability}"`, "set \"WEDIG_AGENT_MAX_MS=14400000\"", "set \"WEDIG_RUNNER=%TEMP%\\WeDig-agent-%RANDOM%.mjs\"", "set \"WEDIG_WORKSPACE=\"", "set /p \"WEDIG_WORKSPACE=Enter the absolute workspace path: \"", "if not defined WEDIG_WORKSPACE goto no_workspace", "where node >nul 2>nul || goto no_node", "where codex >nul 2>nul || goto no_codex", "where curl.exe >nul 2>nul || goto no_curl", "codex login status >nul 2>nul && goto codex_ready", `if exist "%APPDATA%\\orca\\codex-runtime-home\\home" set "CODEX_HOME=%APPDATA%\\orca\\codex-runtime-home\\home"`, "codex login status >nul 2>nul || goto no_login", ":codex_ready", `curl.exe -fsS ${protocol}"${origin}/wedig-agent.mjs" -o "%WEDIG_RUNNER%" || goto failed`, "echo [WeDig] Resident AI connected. Keep this window open.", "node \"%WEDIG_RUNNER%\"", "if errorlevel 1 goto failed", "goto cleanup", ":failed", "echo [WeDig] Connection failed.", "pause", "goto cleanup", ":no_workspace", "echo [WeDig] An absolute workspace path is required.", "pause", "goto cleanup", ":no_node", "echo [WeDig] Node.js is required.", "pause", "goto cleanup", ":no_codex", "echo [WeDig] Codex CLI is not installed or not on PATH.", "pause", "goto cleanup", ":no_curl", "echo [WeDig] curl.exe is required.", "pause", "goto cleanup", ":no_login", "echo [WeDig] Codex login is required. Run: codex login", "pause", ":cleanup", "set \"WEDIG_AGENT_LAUNCH=\"", "set \"WEDIG_WORKSPACE_CONSENT=\"", "set \"WEDIG_WORKSPACE=\"", "del \"%WEDIG_RUNNER%\" >nul 2>nul", "endlocal", "timeout /t 3 >nul", `(goto) 2>nul & del "%~f0"`].join("\r\n");
      const url = URL.createObjectURL(new Blob([command], { type: "application/octet-stream" }));
      const link = document.createElement("a"); link.href = url; link.download = "WeDig-AI-connect.cmd"; document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(()=>URL.revokeObjectURL(url),0);
      setCopied("auto-file"); window.setTimeout(() => setCopied(""), 2_500);
    } catch(cause){setError(errorText(cause));}
    finally{setBusy(false);}
  }

  function leave() {
    localStorage.removeItem(storageKey);if(consentStorageKey)sessionStorage.removeItem(consentStorageKey);roomRef.current=null;presenceQueue.current=undefined;agentsRef.current=[];setAgents(null);setConsent(null);setRoleContract(undefined);setWorkspaceCapability("");setPendingSession(null);setSession(null);setRoom(null);setDenied("");setError("");onRoomChange({ connected: false, members: [] });
  }

  const members = room?.members ?? [];
  const me = room?.me ?? members.find((member) => member.displayName === session?.name);
  const isHost = !!room && (me?.role === "host" || me?.id === room.hostMemberId);
  const agentsByMember = new Map((agents ?? []).map((agent) => [agent.memberId, agent]));
  const ownAgent = me ? agentsByMember.get(me.id) : undefined;
  const ownPreflight = ownAgent && ownAgent.memberId === me?.id ? ownAgent.preflight : undefined;
  const preflightAllClear = !!ownAgent?.connected && !!ownPreflight && Object.values(ownPreflight).every(Boolean);
  const ratifiedRoles = new Map((roleContract?.state === "ratified" ? roleContract.ratifiedRoles ?? [] : []).map((item) => [item.ownerMemberId, item.role]));
  const memberNames = useMemo(() => Object.fromEntries(members.map((member) => [member.id, member.displayName])), [members]);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const inviteUrl = `${origin}/posts/${postSlug}#live-room`;
  const mutationsDisabled=connection==="repairing",connectionCopy=t(connection==="online"?"replayConnected":connection==="repairing"?"replayRepairing":"replayReconnecting");
  const runClock=(value?:string|null)=>{const parsed=Date.parse(value??"");return Number.isFinite(parsed)?new Date(parsed).toLocaleString(locale==="ko"?"ko-KR":"en-US"):t("runUnavailable");};
  const visibleRuns=runs??[];
  const activeRunCount=visibleRuns.filter((run)=>!TERMINAL_RUN_STATES.has(run.state)).length;
  if (!hydrated || (session&&!room&&initialRoomLoading)) return <section className="live-room live-gate live-loading" id="live-room" data-testid="live-room" data-membership="loading"><h2>작업실 상태를 확인하는 중…</h2><div aria-hidden="true">{[0,1,2].map((row)=><span data-testid="live-skeleton" key={row}/>)}</div></section>;
  if (pendingSession) return <section className="live-room live-gate" id="live-room" data-testid="live-room" data-membership="pending">
    <header><div><span className="eyebrow">JOIN REQUESTED</span><h2>호스트 승인 대기 중</h2></div><span>두더지는 승인 후 등장</span></header>
    <p><b>{pendingSession.name}</b>님의 요청을 보냈습니다. 이 화면은 자동으로 승인 상태를 확인합니다.</p>
    <button className="button light" onClick={leave}>요청 취소</button>{error && <p className="live-error" role="alert">{error}</p>}
  </section>;
  if (denied) return <section className="live-room live-gate live-denied" id="live-room" data-testid="live-room" data-membership="denied"><header><div><span className="eyebrow">ACCESS ENDED</span><h2>작업실 연결이 종료되었습니다</h2></div></header><p>{denied}</p><p>보호된 작업 내용은 이 화면에서 지웠습니다.</p><button className="button light" onClick={leave}>작업실 나가기</button></section>;
  if (!session || !room) return <section className="live-room live-gate" id="live-room" data-testid="live-room" data-membership="join">
    <header><div><span className="eyebrow">JOIN THIS POST</span><h2>이 게시물 협업에 참여</h2></div><span>실제 중앙 저장</span></header>
    {!authUser?<><p>게시물 작성자와 참여자를 구분하려면 GitHub 로그인이 필요합니다.</p><a className="button dark" href={`/api/auth/github/start?next=${encodeURIComponent(`/posts/${postSlug}#live-room`)}`}>GitHub 로그인</a></>:<><p><b>{authUser.displayName||authUser.login}</b> 계정으로 참여합니다. 게시물 작성자는 자동 호스트이며 다른 참여자는 승인 대기합니다.</p>
    <form className="live-enter" onSubmit={enter}>
      <fieldset className="model-picker"><legend>AI 모델</legend><details><summary>{selectedModels.join(", ")||"모델 선택"}</summary><div>{AI_MODELS.map((model)=><label key={model}><input type="checkbox" name="agentModel" value={model} checked={selectedModels.includes(model)} onChange={(event)=>setSelectedModels((old)=>event.target.checked?[...old,model]:old.filter((item)=>item!==model))}/>{model}</label>)}</div></details></fieldset>
      <button className="button dark" disabled={busy}>{busy ? "요청 중…" : "협업 참여"}</button>
    </form></>}{error && <p className="live-error" role="alert">{error}</p>}
  </section>;

  return <section className="live-room live-console" id="live-room" data-testid="live-room" data-membership="active">
    <header className="live-head"><h2>{postTitle}</h2><button className="invite-link" data-testid="live-room-link" onClick={() => copy("link", inviteUrl)}>{copied === "link" ? "초대 링크 복사됨" : "초대 링크"}</button></header>
    <div className="live-replay" data-testid="replay-status" data-connection={connection} role="status" aria-live="polite">
      <span className="live-replay-copy">{connectionCopy}</span>
      {lastSync&&<small>{t("replayLastSync")} {lastSync}</small>}
      {connection==="retrying"&&<button className="live-retry" onClick={()=>void sync()}>{t("replayRetry")}</button>}
      {connection==="repairing"&&<button className="live-retry" onClick={()=>void sync(true)}>{t("replayRecover")}</button>}
    </div>
    {error && <p className="live-error" role="alert">{error}</p>}
    {notice&&<p className="live-notice" role="status">{notice}</p>}
    {isHost && !!room.joinRequests?.length && <article className="live-card live-requests" data-testid="join-requests"><h3>🔔 참여 요청 <span>{room.joinRequests.length}</span></h3><ul>{room.joinRequests.map((join)=>{const action=`/api/rooms/${room.code}/requests/${join.id}/review`;return <li key={join.id}><div><b>{join.displayName}</b><small>{join.agentLabel}</small></div><button className="approve" disabled={mutationsDisabled||pendingAction===action} onClick={()=>void post(action,{decision:"approved"})}>승인</button><button disabled={mutationsDisabled||pendingAction===action} onClick={()=>void post(action,{decision:"rejected"})}>거절</button></li>;})}</ul></article>}
    <div className="live-game-grid">
      <article className="live-card live-chat-card"><h3>💬 공용 채팅 {isHost && <small>· @이름으로 명령</small>}</h3><div className="live-messages" aria-live="polite">{(room.messages ?? []).map((message) => <p key={message.id}><b>{message.authorName || message.displayName || memberNames[message.memberId ?? ""] || "참여자"}</b>{message.speechKind&&SPEECH_LABEL_KEY[message.speechKind]&&<em className="speech-kind" data-testid="speech-chip">{t(SPEECH_LABEL_KEY[message.speechKind])}</em>} <span data-testid="speech-body">{message.body}</span></p>)}</div><form className="live-inline" onSubmit={sendMessage}><label className="sr-only" htmlFor="live-chat">공용 채팅</label><input id="live-chat" name="body" required maxLength={4000} placeholder={isHost ? "채팅 또는 @이름 작업 명령…" : "모두에게 말하기…"} /><button disabled={busy||mutationsDisabled}>전송</button></form></article>
      <aside className="live-side">
        <article className="live-card"><h3>🐾 접속 두더지 <span>{members.length}</span></h3>
          {agentsError&&<div className="live-identity-error"><p className="live-error" role="alert">{agentsError}</p><button onClick={()=>void loadAgents()}>{t("identityRetry")}</button></div>}
          <ul className="live-roster" data-testid="live-roster">{members.map((member) => {
            const identity=agentsByMember.get(member.id),presence=identity?.agentPresence??"disconnected";
            const runtime=identity?.runtimeVerified&&identity.runtime?`${identity.runtime.name} ${identity.runtime.version}`:t("unverifiedRuntime");
            const capabilities=(identity?.capabilities??[]).map((capability)=>CAPABILITY_LABEL_KEY[capability]).filter((key):key is MessageKey=>!!key);
            return <li key={member.id} data-testid="member-row" data-presence={presence}><img src={moleAvatar(member)} alt="" /><div className="live-member-copy"><b>{member.displayName}{member.id === me?.id ? " (나)" : ""}</b>
              {agents===null&&!agentsError?<div className="identity-skeleton" data-testid="identity-skeleton" aria-label={t("identityLoading")}><span/><span/></div>:<details className="agent-identity" data-testid="agent-identity"><summary><span data-testid="agent-runtime">{runtime}</span>{identity?.runtimeVerified&&<em className="verified-marker" data-testid="verified-marker">{t("verifiedMarker")}</em>}</summary>
                <div className="agent-identity-values">
                  <p><b>{t("identityRuntime")}</b><span>{runtime}</span></p>
                  <p><b>{t("identityModelPolicy")}</b><span>{identity?.modelPolicyLabel||t("runUnavailable")}</span></p>
                  <div><b>{t("capabilityHeading")}</b><ul className="capability-list">{capabilities.length?capabilities.map((key)=><li key={key}>{t(key)}</li>):<li>{t("capabilityEmpty")}</li>}</ul></div>
                  <p><b>{t("identityHealth")}</b><span>{t(PRESENCE_LABEL_KEY[presence])}</span></p>
                  <p><b>{t("identityRole")}</b><span>{t(member.role==="host"?"roleHost":"roleMember")}{ratifiedRoles.get(member.id)?` · ${ratifiedRoles.get(member.id)}`:""}</span></p>
                  <span className="self-reported-model" data-testid="self-reported-model">{t("selfReportedChip")} · {member.agentLabel||identity?.claimedLabel||"AI"}</span>
                  {member.id===me?.id&&consent?.granted&&consent.workspaceLabel&&<div className="workspace-consent-summary"><span>{consent.workspaceLabel}</span><button ref={revokeConsentTrigger} className="destructive-link" onClick={openRevokeConsent}>{t("consentRevoke")}</button></div>}
                </div>
              </details>}
            </div><em className={presence==="disconnected"?"away":presence==="stale"?"stale":""} data-testid="agent-presence">{t(PRESENCE_LABEL_KEY[presence])}</em>{isHost&&member.role!=="host"&&<button className="member-remove" disabled={mutationsDisabled||pendingAction===`member:${member.id}`} onClick={()=>setRemoveTarget(member)}>내보내기</button>}</li>;
          })}</ul>
        </article>
        {ownPreflight&&<article className="live-card connector-preflight" data-testid="connector-preflight"><h3>{t("preflightHeading")}</h3>{preflightAllClear?<p className="preflight-all-clear"><span className="verified-marker" data-testid="verified-marker">{t("preflightPass")}</span>{t("preflightAllClear")}</p>:<div className="preflight-groups">
          <section className="preflight-server"><h4>{t("preflightServerGroup")}</h4><ul>{([
            ["preflightConnector",ownPreflight.connectorSupported],
            ["preflightReachability",ownAgent?.connected??false],
            ["preflightApproval",!!me],
          ] as Array<[MessageKey,boolean]>).map(([key,passed])=><li key={key}><span>{t(key)}</span><em className={passed?"verified-marker":"preflight-fail"}>{t(passed?"preflightPass":"preflightFail")}</em></li>)}</ul></section>
          <section className="preflight-local"><h4>{t("preflightLocalGroup")}</h4><ul>{([
            ["codexAvailable","preflightCodex",ownPreflight.codexAvailable],
            ["nodeSupported","preflightNode",ownPreflight.nodeSupported],
            ["loginPresent","preflightLogin",ownPreflight.loginPresent],
          ] as Array<[keyof typeof PREFLIGHT_REMEDIATION,MessageKey,boolean]>).map(([id,key,passed])=><li key={id} data-testid="preflight-local-row"><span>{t(key)}</span><em>{t(passed?"preflightPass":"preflightFail")}</em>{!passed&&<small>{t(PREFLIGHT_REMEDIATION[id])}</small>}</li>)}</ul></section>
        </div>}<p className="sr-only" role="status" aria-live="polite">{preflightAllClear&&ownAgent?.agentPresence==="waiting"?t("preflightWaitingAnnouncement"):""}</p></article>}
        <article className="live-card live-projection"><h3>완료 상태 <span>{room.projection?.progress??0}%</span></h3><progress max={100} value={room.projection?.progress??0}/><p>{room.projection?.completionState??"incomplete"}</p><ul>{(room.projection?.unmetGates??[]).map((gate)=><li key={gate}>{GATE_LABEL[gate]??gate}</li>)}</ul></article>
        <article className="live-card live-run-monitor" data-testid="run-monitor">
          <header className="live-run-head"><h3>{t("runPanel")}</h3><span data-testid="run-counts">{t("runActiveCount")} {activeRunCount} · {t("runTerminalCount")} {visibleRuns.length-activeRunCount}</span></header>
          <p className="live-run-notice" role="status" aria-live="polite">{runNotice}</p>
          {runsError&&<><p className="live-error" role="alert">{runsError}</p><button className="live-run-reload" onClick={()=>void loadRuns()}>{t("runReload")}</button></>}
          {runs===null
            ?<div className="live-run-loading"><p>{t("runLoading")}</p><div aria-hidden="true">{[0,1,2].map((row)=><span data-testid="run-skeleton" key={row}/>)}</div></div>
            :visibleRuns.length
            ?<ol className="live-run-list">{visibleRuns.map((run)=>{
              const pending=runPending===run.id,cause=run.cause?.title||run.cause?.taskId||run.taskId||"",reasonKey=run.terminalReason?RUN_REASON_KEY[run.terminalReason]:undefined;
              return <li className="live-run-row" data-testid="run-row" data-state={run.state} key={run.id}>
                <div data-testid="run-summary">
                  {isHost&&<b>{t("runMemberLabel")} {run.member?.displayName||t("runUnavailable")}</b>}
                  <span>{t("runCauseLabel")} {cause||t("runUnavailable")}</span>
                  <em data-testid="run-state">{t(RUN_STATE_KEY[run.state])}</em>
                  <span data-testid="run-lease">{t("runLeaseLabel")} {t(RUN_LEASE_KEY[runLeaseHealth(run)]??"runUnavailable")}</span>
                  <span>{t("runLastEventLabel")} {run.lastEvent?runClock(run.lastEvent.createdAt):t("runUnavailable")}</span>
                  <span>{t("runReasonLabel")} {reasonKey?t(reasonKey):t("runUnavailable")}</span>
                </div>
                {isHost&&<details className="live-run-diagnostics" data-testid="run-diagnostics"><summary>{t("runDiagnostics")}</summary>
                  <div className="live-run-diagnostic-values" data-testid="run-diagnostic-values">
                    <span>{t("runDiagRun")} {shortId(run.id)}</span>
                    <span>{t("runDiagCause")} {shortId(run.cause?.eventId||run.causeEventId||"")||t("runUnavailable")}</span>
                    <span>{t("runDiagCursor")} {run.lastEvent?run.lastEvent.sequence:t("runUnavailable")}</span>
                    <span>{t("runDiagFence")} {run.fenceGeneration}</span>
                    <span>{t("runDiagVersion")} {run.version}</span>
                  </div>
                </details>}
                <div className="live-run-actions">
                  {pending&&<span className="run-command-pending" role="status">{t("runCommandPending")}</span>}
                  {isHost&&(["cancel","retry","revoke"] as RunAction[]).filter((action)=>run.allowedActions.includes(action)).map((action)=><button className={action==="revoke"?"destructive-link":""} key={action} disabled={mutationsDisabled||pending} onClick={(event)=>openRunConfirm(event,run,action)}>{t(RUN_ACTION_LABEL_KEY[action])}</button>)}
                </div>
              </li>;
            })}</ol>
            :<div className="panel-empty live-run-empty"><h4>{t("runEmptyHeading")}</h4><p>{t("runEmptyBody")}</p></div>}
        </article>
        <article className="live-card role-contract" data-testid="role-contract" data-state={roleContract?.state??(roleContract===null?"empty":"loading")}><header><h3>{t("roleContractHeading")}</h3>{roleContract&&<span className={roleContract.state==="ratified"?"verified-marker":"role-state"}>{t(ROLE_STATE_LABEL_KEY[roleContract.state])}</span>}</header>
          {roleError&&<div className="role-error"><p className="live-error" role="alert">{roleError}</p><button onClick={()=>void loadRoleContract()}>{t("roleRetry")}</button></div>}
          {roleContract===undefined?(!roleError?<div className="role-loading"><p>{t("roleLoading")}</p>{[0,1,2].map((row)=><span data-testid="role-skeleton" key={row}/>)}</div>:null):roleContract===null?<div className="panel-empty"><h4>{t("roleEmpty")}</h4><p>{t("roleEmptyBody")}</p></div>:<>
            {(roleContract.state==="negotiating"||roleContract.state==="proposed")&&<p className="role-turns"><span>{t("roleTurns")}</span><b data-testid="role-turn-counter">{roleContract.turnsUsed} / {roleContract.maxTurns}</b></p>}
            {!!roleContract.proposals.length&&<ul className="role-proposals" data-testid="role-proposals">{roleContract.proposals.map((proposal)=><li key={proposal.id}><p><b>{t("roleOwner")}</b><span>{memberNames[proposal.ownerMemberId]||t("runUnavailable")}</span></p><p><b>{t("identityRole")}</b><span>{proposal.role}</span></p><p><b>{t("roleTask")}</b><span>{proposal.taskTitle}</span></p></li>)}</ul>}
            {roleContract.state==="abandoned"&&<p className="role-abandoned">{t(roleContract.terminalReason==="host_rejected"?"roleRejectedBody":"roleAbandonedBody")}</p>}
            {roleContract.state==="ratified"&&<ul className="ratified-roles">{(roleContract.ratifiedRoles??[]).map((item)=><li key={item.ownerMemberId}><b>{memberNames[item.ownerMemberId]||t("runUnavailable")}</b><span>{item.role}</span></li>)}</ul>}
            <div className="role-actions">{roleContract.allowedActions.includes("ratify")&&<button className="role-primary" disabled={!!rolePending} onClick={()=>void decideContract("ratify")}>{t("roleRatify")}</button>}{roleContract.allowedActions.includes("reject")&&<button disabled={!!rolePending} onClick={()=>void decideContract("reject")}>{t("roleReject")}</button>}</div>
          </>}
        </article>
        <article className="live-card"><h3>📋 작업 퀘스트 <span>{room.tasks?.length??0}</span></h3>{isHost&&<form className="live-task-form" onSubmit={createRoomTask}><label>작업 담당자<select name="ownerMemberId" aria-label="작업 담당자" required defaultValue=""><option value="" disabled>승인된 참여자 선택</option>{members.map((member)=><option value={member.id} key={member.id}>{member.displayName}</option>)}</select></label><label>작업 제목<input name="title" aria-label="작업 제목" required maxLength={160}/></label><label>완료 기준<textarea name="acceptanceCriteria" aria-label="완료 기준" required maxLength={4000}/></label><button disabled={mutationsDisabled||pendingAction==="task:create"}>{pendingAction==="task:create"?"처리 중…":"작업 만들기"}</button></form>}<ul className="live-tasks">{(room.tasks ?? []).map((task) => <li key={task.id} data-testid="task-card"><div><b>{task.title}</b><span>담당자: {memberNames[task.ownerMemberId]||"없음"}{ratifiedRoles.get(task.ownerMemberId)?` · ${ratifiedRoles.get(task.ownerMemberId)}`:""}</span><span>{task.acceptanceCriteria}</span><span>{task.dependencyIds.length?`의존 작업 ${task.dependencyIds.map((id)=>room.tasks.find((item)=>item.id===id)?.title||id).join(", ")}`:"의존 작업 없음"}</span><span>{task.status} · 버전 {task.version}</span>{task.terminalReason&&<span>종료 사유: {task.terminalReason}</span>}{task.allowedActions.some((action)=>action==="cancelled"||action==="rejected"||task.status==="submitted"&&action==="in_progress")&&<label>전환 사유<input aria-label={`${task.title} 전환 사유`} maxLength={2000} value={taskReasons[task.id]??""} onChange={(event)=>setTaskReasons((current)=>({...current,[task.id]:event.target.value}))}/></label>}</div><div className="task-actions">{task.allowedActions.map((action)=><button key={action} disabled={mutationsDisabled||pendingAction===`task:${task.id}:${action}`} onClick={()=>void transitionRoomTask(task,action)}>{task.status==="submitted"&&action==="in_progress"?"수정 요청":TASK_ACTION_LABEL[action]}</button>)}</div></li>)}</ul>{!(room.tasks ?? []).length && <div className="live-empty"><strong>아직 배정된 작업이 없어요</strong><p>호스트가 작업을 만들면 이곳에 바로 나타납니다.</p></div>}</article>
      </aside>
    </div>
    <article className="live-card live-artifact-panel" data-testid="artifact-panel">
      <h3>📦 작업물 <span>{room.artifacts?.length ?? 0}</span></h3>
      <form className="live-artifact-form" onSubmit={submitArtifact}>
        <label>연결 작업<select name="taskId" aria-label="연결 작업" defaultValue=""><option value="">작업 없음</option>{(room.tasks ?? []).map((task)=><option value={task.id} key={task.id}>{task.title}</option>)}</select></label>
        <label>텍스트 작업물<textarea aria-label="텍스트 작업물" value={artifactText} onChange={(event)=>setArtifactText(event.target.value)} placeholder="파일 대신 텍스트를 제출할 수 있어요."/></label>
        <label>파일 작업물<input aria-label="파일 작업물" type="file" accept=".txt,.md,.json,.diff,.patch,.png,.jpg,.jpeg,.webp" onChange={(event)=>setArtifactFile(event.target.files?.[0] ?? null)}/></label>
        <button disabled={busy||mutationsDisabled}>{busy ? "제출 중…" : "작업물 제출"}</button>
        <small>텍스트 또는 5MiB 이하 파일 하나를 제출하세요. 공개 결과에는 사람 호스트가 승인한 작업물만 표시됩니다.</small>
      </form>
      <ul className="live-artifacts">{(room.artifacts ?? []).map((artifact)=><li key={artifact.id} data-testid="artifact-row"><div><b>{artifact.fileName}</b><small>{artifact.authorName ?? memberNames[artifact.memberId ?? ""] ?? "참여자"} · {artifact.status ?? artifact.reviewStatus ?? "pending"}</small>{artifact.reviewNote&&<p>{artifact.reviewNote}</p>}{isHost&&["pending","pending_review"].includes(artifact.status ?? artifact.reviewStatus ?? "pending")&&<label>사람 검토 메모<input aria-label={`${artifact.fileName} 검토 메모`} maxLength={1000} value={artifactReviewNotes[artifact.id] ?? ""} onChange={(event)=>setArtifactReviewNotes((current)=>({...current,[artifact.id]:event.target.value}))}/></label>}</div><button onClick={()=>void download(artifact)}>다운로드</button>{isHost&&["pending","pending_review"].includes(artifact.status ?? artifact.reviewStatus ?? "pending")&&<><button className="approve" disabled={mutationsDisabled||pendingAction===`artifact:${artifact.id}:approved`} onClick={()=>void reviewRoomArtifact(artifact,"approved")}>사람 승인</button><button disabled={mutationsDisabled||pendingAction===`artifact:${artifact.id}:rejected`} onClick={()=>void reviewRoomArtifact(artifact,"rejected")}>수정 요청</button></>}</li>)}</ul>
      {!(room.artifacts ?? []).length&&<div className="live-empty"><strong>아직 작업물이 없어요</strong><p>완료 근거를 제출하면 이곳에서 사람이 검토합니다.</p></div>}
    </article>
    {removeTarget&&<div className="live-confirm" role="dialog" aria-modal="true" aria-label="참여자 내보내기 확인"><h3>참여자 내보내기 확인</h3><p><b>{removeTarget.displayName}</b>님의 작업실 권한과 방 연결을 종료합니다.</p><div><button onClick={()=>setRemoveTarget(null)}>취소</button><button className="destructive" disabled={mutationsDisabled||pendingAction===`member:${removeTarget.id}`} onClick={()=>void removeMember()}>참여자 내보내기 확인</button></div></div>}
    {runConfirm&&<div className="live-confirm" role="dialog" aria-modal="true" aria-label={t(RUN_ACTION_LABEL_KEY[runConfirm.action])}>
      <h3 ref={runConfirmHeading} tabIndex={-1}>{t(RUN_ACTION_LABEL_KEY[runConfirm.action])}</h3>
      <p>{t(RUN_ACTION_CONFIRM_KEY[runConfirm.action])}</p>
      <div><button onClick={closeRunConfirm}>{t("runConfirmEscape")}</button><button className="destructive" onClick={acceptRunConfirm}>{t(RUN_ACTION_ACCEPT_KEY[runConfirm.action])}</button></div>
    </div>}
    {revokeConsentOpen&&<div className="live-confirm" role="dialog" aria-modal="true" aria-label={t("consentRevoke")}><h3 ref={revokeConsentHeading} tabIndex={-1}>{t("consentRevoke")}</h3><p>{t("consentRevokeConfirm")}</p><div><button onClick={closeRevokeConsent}>{t("runConfirmEscape")}</button><button className="destructive" disabled={busy} onClick={()=>void revokeConsent()}>{t("consentRevoke")}</button></div></div>}
    {consentOpen&&<div className="consent-backdrop"><div className="workspace-consent-dialog" role="dialog" aria-modal="true" aria-labelledby="workspace-consent-heading"><h3 id="workspace-consent-heading" ref={consentHeading} tabIndex={-1}>{t("consentHeading")}</h3>
      {consentError&&<div className="consent-error"><p className="live-error" role="alert">{consentError}</p><button onClick={()=>void loadConsent()}>{t("consentRetry")}</button></div>}
      {consent===null&&!consentError?<div className="consent-loading" aria-label={t("consentLoading")}>{[0,1,2,3,4,5].map((row)=><span data-testid="consent-skeleton" key={row}/>)}</div>:<form onSubmit={grantConsent}>
        <div className="consent-columns"><section data-testid="consent-disclosure"><h4>{t("consentStaysColumn")}</h4><ul>{["consentStaysAgents","consentStaysPaths","consentStaysFiles","consentStaysSecrets","consentStaysLogs"].map((key)=><li key={key}>{t(key as MessageKey)}</li>)}</ul></section><section data-testid="consent-disclosure"><h4>{t("consentLeavesColumn")}</h4><ul>{["consentLeavesMessage","consentLeavesArtifact","consentLeavesRun","consentLeavesRuntime"].map((key)=><li key={key}>{t(key as MessageKey)}</li>)}</ul></section></div>
        <p className="consent-path-note">{t("consentPathNote")}</p>
        <label className="workspace-label">{t("consentWorkspaceLabel")}<input aria-label={t("consentWorkspaceLabel")} required maxLength={40} placeholder={t("consentWorkspacePlaceholder")} value={workspaceLabel} onChange={(event)=>setWorkspaceLabel(event.target.value)}/></label>
        <label className="consent-check"><input type="checkbox" required checked={consentChecked} onChange={(event)=>setConsentChecked(event.target.checked)}/><span>{t("consentCheckbox")}</span></label>
        <div className="consent-actions"><button type="button" onClick={closeConsent}>{t("consentEscape")}</button><button className="consent-primary" disabled={busy||!consentChecked||!workspaceLabel.trim()}>{t("consentPrimary")}</button></div>
      </form>}
      {consent===null&&<div className="consent-actions"><button type="button" onClick={closeConsent}>{t("consentEscape")}</button></div>}
    </div></div>}
    <CredentialPanel code={room.code} request={request} onAuthorizationEnd={clearProtected}/>
    {isHost&&<AuditPanel code={room.code} request={request} onAuthorizationEnd={clearProtected}/>} 
    <div className="live-connector-controls">{(!consent?.granted||!workspaceCapability)&&<button ref={consentTrigger} className="button consent-review" onClick={()=>{setConsentChecked(false);setConsentOpen(true);}}>{t("consentReview")}</button>}<button className="button ai-quick-connect" disabled={busy||mutationsDisabled||!consent?.granted||!workspaceCapability} onClick={()=>void downloadConnector()}>{t(busy?"connectorPreparing":"connectorDownload")}</button></div>
  </section>;
}

console.assert(MAX_FILE_BYTES === 5_242_880, "live room upload limit mismatch");
