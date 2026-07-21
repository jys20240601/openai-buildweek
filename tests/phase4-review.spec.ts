import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  createRoom,
  createTask,
  issueRoomAgentToken,
  joinRoom,
  listArtifacts,
  listPostArtifacts,
  submitArtifact,
  type RoomAuth,
} from "../src/lib/collab-store";
import { database } from "../src/lib/db";

type EvidenceRef = { type: "artifact" | "message" | "task"; id: string };
type ReviewInput = {
  decision: "approved" | "revision_requested" | "dissent";
  evidenceNote: string;
  evidenceRefs: EvidenceRef[];
  expectedVersion: number;
  commandId: string;
};
type PublicationInput = {
  decision: "publish" | "reject" | "request_revision";
  note?: string;
  limitations?: string;
  expectedArtifactVersion: number;
  expectedDecisionVersion: number;
  commandId: string;
};
type Phase4Domain = {
  reviewArtifactRevision?: (auth: RoomAuth, artifactId: string, input: ReviewInput) => {
    review: { id: string; artifactId: string; reviewerMemberId: string; decision: string; evidenceNote: string; evidenceRefs: EvidenceRef[]; independent: boolean; artifactVersion: number };
    replayed: boolean;
    receipt: { id: string };
  } | undefined;
  decideArtifactPublication?: (auth: RoomAuth, artifactId: string, input: PublicationInput) => {
    publication: { id: string; artifactId: string; hostMemberId: string; decision: string; decisionVersion: number; artifactVersion: number; limitations: string | null };
    replayed: boolean;
    allowedPublicationActions: string[];
    receipt: { id: string };
  } | undefined;
};

const authorization = (token: string) => ({ Authorization: `Bearer ${token}` });

function roomAuth(
  room: { id: string; code: string },
  member: { id: string; displayName: string; role: "host" | "member" },
  credentialId: string,
  credentialClass: "browser" | "room-agent" = "browser",
): RoomAuth {
  return {
    memberId: member.id,
    roomId: room.id,
    code: room.code,
    displayName: member.displayName,
    role: member.role,
    membershipStatus: "approved",
    credentialClass,
    credentialId,
  };
}

function fixture(label: string) {
  const key = `${label}-${randomUUID()}`;
  const created = createRoom(`Phase 4 review ${label}`, "Publication Host", { id: `user-host-${key}` }, `room-${key}`);
  const host = roomAuth(created.room, created.member, created.credentialId);
  const producerJoin = joinRoom(created.room.code, "Artifact Producer", { id: `user-producer-${key}` }, "Codex", `join-producer-${key}`)!;
  const reviewerJoin = joinRoom(created.room.code, "Independent Reviewer", { id: `user-reviewer-${key}` }, "Codex", `join-reviewer-${key}`)!;
  const browserJoin = joinRoom(created.room.code, "Browser Reviewer", { id: `user-browser-${key}` }, undefined, `join-browser-${key}`)!;
  const producer = roomAuth(created.room, producerJoin.member, producerJoin.credentialId);
  const reviewer = roomAuth(created.room, reviewerJoin.member, reviewerJoin.credentialId);
  const browserReviewer = roomAuth(created.room, browserJoin.member, browserJoin.credentialId);
  const task = createTask(host, {
    ownerMemberId: producer.memberId,
    title: `Exact revision review ${label}`,
    acceptanceCriteria: "A different reviewer checks the exact checksum before a human publishes.",
    commandId: `task-${key}`,
  }).task;
  const first = submitArtifact(producer, {
    taskId: task.id,
    fileName: `${key}-r1.md`,
    mediaType: "text/markdown",
    content: Buffer.from("first exact revision"),
    idempotencyKey: `${key}-r1`,
  }).artifact;
  const second = submitArtifact(producer, {
    taskId: task.id,
    previousArtifactId: first.id,
    fileName: `${key}-r2.md`,
    mediaType: "text/markdown",
    content: Buffer.from("second exact revision"),
    idempotencyKey: `${key}-r2`,
  }).artifact;
  const producerAgentIssued = issueRoomAgentToken(producer, `producer-agent-${key}`);
  const reviewerAgentIssued = issueRoomAgentToken(reviewer, `reviewer-agent-${key}`);
  return {
    key,
    room: created.room,
    host,
    hostToken: created.token!,
    producer,
    producerToken: producerJoin.token!,
    producerAgent: roomAuth(created.room, producerJoin.member, producerAgentIssued.credentialId, "room-agent"),
    producerAgentToken: producerAgentIssued.token!,
    reviewer,
    reviewerToken: reviewerJoin.token!,
    reviewerAgent: roomAuth(created.room, reviewerJoin.member, reviewerAgentIssued.credentialId, "room-agent"),
    reviewerAgentToken: reviewerAgentIssued.token!,
    browserReviewer,
    browserReviewerToken: browserJoin.token!,
    task,
    first,
    second,
  };
}

async function reviewDomain(): Promise<Phase4Domain & Required<Pick<Phase4Domain, "reviewArtifactRevision">>> {
  const loaded = await import("../src/lib/collab-store") as unknown as Phase4Domain;
  expect(typeof loaded.reviewArtifactRevision, "reviewArtifactRevision must be exported").toBe("function");
  return loaded as Phase4Domain & Required<Pick<Phase4Domain, "reviewArtifactRevision">>;
}

async function publicationDomain(): Promise<Required<Phase4Domain>> {
  const loaded = await reviewDomain();
  expect(typeof loaded.decideArtifactPublication, "decideArtifactPublication must be exported").toBe("function");
  return loaded as Required<Phase4Domain>;
}

test("UI4-01 artifact actions are projected by server identity and exact revision", async () => {
  const fx = fixture("allowed-actions"), api = await reviewDomain();
  const own = listArtifacts(fx.producer).find((artifact) => artifact.id === fx.second.id)!;
  expect(own.allowedReviewActions).toEqual([]);
  expect(own.allowedPublicationActions).toEqual([]);
  const reviewer = listArtifacts(fx.reviewer).find((artifact) => artifact.id === fx.second.id)!;
  expect(reviewer.allowedReviewActions).toEqual(["approved", "revision_requested", "dissent"]);
  expect(reviewer.allowedPublicationActions).toEqual([]);
  const blockedHost = listArtifacts(fx.host).find((artifact) => artifact.id === fx.second.id)!;
  expect(blockedHost).toMatchObject({ allowedPublicationActions: [], publicationBlockedReason: "independent_review_required" });
  api.reviewArtifactRevision(fx.reviewerAgent, fx.second.id, reviewInput(`${fx.key}-allowed-actions`));
  const readyHost = listArtifacts(fx.host).find((artifact) => artifact.id === fx.second.id)!;
  expect(readyHost.allowedPublicationActions).toEqual(["publish", "reject", "request_revision"]);
  expect(readyHost.publicationBlockedReason).toBeNull();
});

async function mcpTools(client: APIRequestContext, token: string) {
  const response = await client.post("/api/mcp", {
    headers: { ...authorization(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
    data: { jsonrpc: "2.0", id: randomUUID(), method: "tools/list", params: {} },
  });
  expect(response).toBeOK();
  return response.text();
}

async function mcpCall(client: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return client.post("/api/mcp", {
    headers: { ...authorization(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
    data: { jsonrpc: "2.0", id: randomUUID(), method: "tools/call", params: { name, arguments: args } },
  });
}

function reviewInput(key: string, decision: ReviewInput["decision"] = "approved", overrides: Partial<ReviewInput> = {}): ReviewInput {
  return {
    decision,
    evidenceNote: `Independent evidence for ${key}`,
    evidenceRefs: [],
    expectedVersion: 1,
    commandId: key,
    ...overrides,
  };
}

test("REV4-01 exact-revision reviews are independent, append-only, evidence-bound, and replay-safe", async () => {
  const fx = fixture("domain-review");
  const api = await reviewDomain();
  const input = reviewInput(`${fx.key}-approved`, "approved", { evidenceRefs: [{ type: "task", id: fx.task.id }, { type: "artifact", id: fx.second.id }] });
  const approved = api.reviewArtifactRevision(fx.reviewerAgent, fx.second.id, input)!;
  expect(approved).toMatchObject({
    replayed: false,
    review: { artifactId: fx.second.id, reviewerMemberId: fx.reviewer.memberId, decision: "approved", independent: true, artifactVersion: 1, evidenceRefs: input.evidenceRefs },
  });
  const replay = api.reviewArtifactRevision(fx.reviewerAgent, fx.second.id, input)!;
  expect(replay).toMatchObject({ replayed: true, review: { id: approved.review.id } });
  expect(replay.receipt).toEqual(approved.receipt);
  expect(() => api.reviewArtifactRevision(fx.reviewerAgent, fx.second.id, { ...input, decision: "dissent" })).toThrow(/IDEMPOTENCY_CONFLICT/);
  expect(() => api.reviewArtifactRevision(fx.producer, fx.second.id, reviewInput(`${fx.key}-self`))).toThrow(/FORBIDDEN/);
  expect(() => api.reviewArtifactRevision(fx.browserReviewer, fx.second.id, reviewInput(`${fx.key}-empty`, "approved", { evidenceNote: "" }))).toThrow(/INVALID_INPUT/);

  const dissent = api.reviewArtifactRevision(fx.browserReviewer, fx.second.id, reviewInput(`${fx.key}-dissent`, "dissent"))!;
  expect(dissent.review).toMatchObject({ decision: "dissent", independent: true, artifactId: fx.second.id });
  const rows = database().prepare("SELECT id,artifact_id,reviewer_member_id,decision,independent,event_sequence FROM artifact_reviews WHERE artifact_id=? ORDER BY event_sequence,id")
    .all(fx.second.id) as Array<{ id: string; artifact_id: string; reviewer_member_id: string; decision: string; independent: number; event_sequence: number }>;
  expect(rows.map((row) => row.decision)).toEqual(["approved", "dissent"]);
  expect(new Set(rows.map((row) => row.reviewer_member_id))).toEqual(new Set([fx.reviewer.memberId, fx.browserReviewer.memberId]));
  expect(rows.every((row) => row.independent === 1 && row.event_sequence > 0)).toBe(true);
  expect(() => database().prepare("UPDATE artifact_reviews SET decision='dissent' WHERE id=?").run(rows[0].id)).toThrow(/ARTIFACT_REVIEW_APPEND_ONLY/);
  expect(() => database().prepare("DELETE FROM artifact_reviews WHERE id=?").run(rows[0].id)).toThrow(/ARTIFACT_REVIEW_APPEND_ONLY/);
  expect(database().prepare("SELECT COUNT(*) count FROM artifact_reviews WHERE artifact_id=?").get(fx.first.id)).toMatchObject({ count: 0 });
});

test("REV4-02 REST and MCP share review decisions while producer, missing, unsafe, and cross-room attempts fail closed", async ({ request }) => {
  const fx = fixture("review-parity");
  const tools = await mcpTools(request, fx.reviewerAgentToken);
  expect(tools).toContain("review_room_artifact");
  expect(tools).not.toMatch(/publish_room_artifact|decide_artifact_publication|publication_room_artifact/);

  const rest = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.second.id}/review`, {
    headers: authorization(fx.browserReviewerToken),
    data: reviewInput(`${fx.key}-rest`, "revision_requested", { evidenceRefs: [{ type: "task", id: fx.task.id }] }),
  });
  expect(rest).toBeOK();
  expect(await rest.json()).toMatchObject({ review: { decision: "revision_requested", artifactId: fx.second.id, independent: true } });

  const mcp = await mcpCall(request, fx.reviewerAgentToken, "review_room_artifact", {
    artifactId: fx.second.id,
    ...reviewInput(`${fx.key}-mcp`, "approved", { evidenceRefs: [{ type: "artifact", id: fx.second.id }] }),
  });
  expect(mcp).toBeOK();
  expect(await mcp.text()).toContain("\"decision\":\"approved\"");

  const selfRest = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.second.id}/review`, {
    headers: authorization(fx.producerToken), data: reviewInput(`${fx.key}-self-rest`),
  });
  expect(selfRest.status()).toBe(403);
  expect(await selfRest.json()).toMatchObject({ errorCode: "FORBIDDEN" });
  const selfMcp = await mcpCall(request, fx.producerAgentToken, "review_room_artifact", { artifactId: fx.second.id, ...reviewInput(`${fx.key}-self-mcp`) });
  expect(await selfMcp.text()).toContain("FORBIDDEN");

  const missing = await request.post(`/api/rooms/${fx.room.code}/artifacts/${randomUUID()}/review`, {
    headers: authorization(fx.reviewerToken), data: reviewInput(`${fx.key}-missing`),
  });
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toMatchObject({ errorCode: "NOT_FOUND" });

  const other = fixture("cross-room-review");
  const reviewCount = () => Number((database().prepare("SELECT COUNT(*) count FROM artifact_reviews WHERE artifact_id=?")
    .get(fx.second.id) as { count: number }).count);
  const before = reviewCount();
  const unsafe = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.second.id}/review`, {
    headers: authorization(fx.reviewerToken),
    data: reviewInput(`${fx.key}-unsafe-ref`, "approved", { evidenceRefs: [{ type: "task", id: other.task.id }] }),
  });
  expect(unsafe.status()).toBe(400);
  expect(await unsafe.json()).toMatchObject({ errorCode: "INVALID_INPUT" });
  const crossRoom = await mcpCall(request, other.reviewerAgentToken, "review_room_artifact", {
    artifactId: fx.second.id,
    ...reviewInput(`${other.key}-foreign-artifact`, "approved", { evidenceRefs: [{ type: "artifact", id: fx.second.id }] }),
  });
  expect(await crossRoom.text()).toContain("NOT_FOUND");
  expect(reviewCount()).toBe(before);
});

test("PUB4-01 publication is an append-only host-browser boundary with independent-review gating and no MCP tool", async ({ request }) => {
  const fx = fixture("publication-boundary");
  const api = await publicationDomain();
  const input: PublicationInput = {
    decision: "publish",
    note: "Host checked the exact reviewed revision.",
    limitations: "Small-room evidence only.",
    expectedArtifactVersion: 1,
    expectedDecisionVersion: 0,
    commandId: `${fx.key}-publish`,
  };
  expect(() => api.decideArtifactPublication(fx.host, fx.second.id, input)).toThrow(/REVIEW_REQUIRED/);
  expect(database().prepare("SELECT COUNT(*) count FROM artifact_publication_decisions WHERE artifact_id=?").get(fx.second.id)).toMatchObject({ count: 0 });
  api.reviewArtifactRevision(fx.reviewerAgent, fx.second.id, reviewInput(`${fx.key}-review-before-publish`,"approved",{evidenceNote:"PUBLIC_REVIEW_EVIDENCE",evidenceRefs:[{type:"task",id:fx.task.id}]}));

  const published = api.decideArtifactPublication(fx.host, fx.second.id, input)!;
  expect(published).toMatchObject({ replayed: false, publication: { artifactId: fx.second.id, hostMemberId: fx.host.memberId, decision: "publish", decisionVersion: 1, artifactVersion: 1 } });
  const replay = api.decideArtifactPublication(fx.host, fx.second.id, input)!;
  expect(replay).toMatchObject({ replayed: true, publication: { id: published.publication.id, decisionVersion: 1 } });
  expect(replay.receipt).toEqual(published.receipt);
  expect(() => api.decideArtifactPublication(fx.host, fx.second.id, { ...input, decision: "reject" })).toThrow(/IDEMPOTENCY_CONFLICT/);
  const publicSlug=`public-${fx.key}`;database().prepare("UPDATE rooms SET post_slug=? WHERE id=?").run(publicSlug,fx.room.id);
  const publicView=JSON.stringify(listPostArtifacts(publicSlug));
  expect(publicView).toContain("PUBLIC_REVIEW_EVIDENCE");
  expect(publicView).not.toContain("evidenceRefs");
  expect(publicView).toContain("Small-room evidence only.");
  const requested = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.second.id}/publication`, {
    headers: authorization(fx.hostToken),
    data: { ...input, decision: "request_revision", expectedDecisionVersion: 1, commandId: `${fx.key}-request-revision` },
  });
  expect(requested).toBeOK();
  expect(await requested.json()).toMatchObject({ publication: { decision: "request_revision", decisionVersion: 2, artifactId: fx.second.id } });
  const rejected = api.decideArtifactPublication(fx.host, fx.second.id, {
    ...input, decision: "reject", expectedDecisionVersion: 2, commandId: `${fx.key}-reject`,
  })!;
  expect(rejected.publication).toMatchObject({ decision: "reject", decisionVersion: 3 });
  expect(listArtifacts(fx.host).find((artifact)=>artifact.id===fx.second.id)?.publications.map((decision)=>decision.decision)).toEqual(["publish","request_revision","reject"]);
  expect(() => api.decideArtifactPublication(fx.browserReviewer, fx.second.id, { ...input, commandId: `${fx.key}-member-publish` })).toThrow(/FORBIDDEN/);
  expect(() => api.decideArtifactPublication({ ...fx.host, credentialClass: "room-agent" }, fx.second.id, { ...input, commandId: `${fx.key}-agent-publish` })).toThrow(/FORBIDDEN/);

  for (const token of [fx.hostToken, fx.reviewerAgentToken, fx.producerAgentToken]) {
    expect(await mcpTools(request, token)).not.toMatch(/publish_room_artifact|decide_artifact_publication|publication_room_artifact/);
  }
  const denied = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.second.id}/publication`, {
    headers: authorization(fx.reviewerToken), data: { ...input, commandId: `${fx.key}-rest-member-publish` },
  });
  expect(denied.status()).toBe(403);
  const deniedAgent = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.second.id}/publication`, {
    headers: authorization(fx.reviewerAgentToken), data: { ...input, commandId: `${fx.key}-rest-agent-publish` },
  });
  expect(deniedAgent.status()).toBe(403);
});

test("PUB4-02 exact decision-head concurrency and a successor's empty state prevent inherited publication", async ({ request }) => {
  const fx = fixture("publication-head");
  const api = await publicationDomain();
  api.reviewArtifactRevision(fx.reviewerAgent, fx.first.id, reviewInput(`${fx.key}-review-first`));
  const base: Omit<PublicationInput, "decision" | "commandId"> = {
    note: "Host exact-revision decision.",
    limitations: "Visible limitation.",
    expectedArtifactVersion: 1,
    expectedDecisionVersion: 0,
  };
  const attempts = await Promise.allSettled([
    Promise.resolve().then(() => api.decideArtifactPublication(fx.host, fx.first.id, { ...base, decision: "publish", commandId: `${fx.key}-publish-a` })),
    Promise.resolve().then(() => api.decideArtifactPublication(fx.host, fx.first.id, { ...base, decision: "reject", commandId: `${fx.key}-publish-b` })),
  ]);
  expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
  expect(String((attempts.find((attempt) => attempt.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/STALE_DECISION_VERSION|STALE_VERSION/);
  expect(database().prepare("SELECT COUNT(*) count FROM artifact_publication_decisions WHERE artifact_id=? AND source='live'").get(fx.first.id)).toMatchObject({ count: 1 });
  expect(database().prepare("SELECT COUNT(*) count FROM artifact_publication_decisions WHERE artifact_id=?").get(fx.second.id)).toMatchObject({ count: 0 });

  const missing = await request.post(`/api/rooms/${fx.room.code}/artifacts/${randomUUID()}/publication`, {
    headers: authorization(fx.hostToken), data: { ...base, decision: "reject", commandId: `${fx.key}-missing` },
  });
  expect(missing.status()).toBe(404);
  const stale = await request.post(`/api/rooms/${fx.room.code}/artifacts/${fx.first.id}/publication`, {
    headers: authorization(fx.hostToken), data: { ...base, decision: "request_revision", commandId: `${fx.key}-stale` },
  });
  expect(stale.status()).toBe(409);
  expect(await stale.json()).toMatchObject({ errorCode: expect.stringMatching(/STALE/) });
});
