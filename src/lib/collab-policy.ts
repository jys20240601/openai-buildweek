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
  "presence.write",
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
};

const hostActions = new Set<CollabAction>(["membership.review", "membership.remove", "task.create", "artifact.review", "audit.read"]);

export function authorizeAction(principal: CollabPrincipal, action: CollabAction) {
  if (principal.membershipStatus !== "approved" || hostActions.has(action) && principal.role !== "host") {
    throw new Error("FORBIDDEN");
  }
  return principal;
}
