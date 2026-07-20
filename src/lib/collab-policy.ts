export const COLLAB_ACTIONS = [
  "room.read",
  "membership.review",
  "membership.remove",
  "task.create",
  "task.transition",
  "message.create",
  "artifact.submit",
  "artifact.review",
  "audit.read",
  "credential.manage",
  "presence.write",
  "run.claim",
  "run.rekey",
] as const;

export type CollabAction = typeof COLLAB_ACTIONS[number];
export type CollabPrincipal = {
  memberId: string;
  roomId: string;
  code: string;
  displayName: string;
  role: "host" | "member";
  membershipStatus: "approved";
  credentialClass: "browser" | "room-agent";
  credentialId?: string;
};

const hostActions = new Set<CollabAction>(["membership.review", "membership.remove", "task.create", "artifact.review", "audit.read"]);

export function authorizeAction(principal: CollabPrincipal, action: CollabAction) {
  if (principal.membershipStatus !== "approved" || hostActions.has(action) && principal.role !== "host" ||
    ["credential.manage", "artifact.review"].includes(action) && principal.credentialClass !== "browser" ||
    ["run.claim", "run.rekey"].includes(action) && principal.credentialClass !== "room-agent") {
    throw new Error("FORBIDDEN");
  }
  return principal;
}
