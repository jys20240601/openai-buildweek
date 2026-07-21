export const COLLAB_ACTIONS = [
  "room.read",
  "membership.review",
  "membership.remove",
  "task.create",
  "task.transition",
  "message.create",
  "artifact.submit",
  "artifact.review",
  "artifact.publish",
  "audit.read",
  "credential.manage",
  "presence.write",
  "run.claim",
  "run.rekey",
  "connector.report",
  "consent.manage",
  "contract.propose",
  "contract.ratify",
  "authority.revoke",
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

const hostActions = new Set<CollabAction>([
  "membership.review", "membership.remove", "task.create", "artifact.publish", "audit.read",
  "contract.ratify", "authority.revoke",
]);

// Actions a person must take in a browser. Ratification and authority revocation are the human
// approval boundary over work an agent performed, so host role alone is not enough: a resident agent
// holding a host member's room-agent credential must not be able to ratify its own proposal or
// revoke the authority that governs it.
const browserActions = new Set<CollabAction>([
  "credential.manage", "artifact.publish", "consent.manage", "contract.ratify", "authority.revoke",
]);

// Actions only a resident connector performs on its own behalf.
const roomAgentActions = new Set<CollabAction>(["run.claim", "run.rekey", "connector.report", "contract.propose"]);

export function authorizeAction(principal: CollabPrincipal, action: CollabAction) {
  if (principal.membershipStatus !== "approved" || hostActions.has(action) && principal.role !== "host" ||
    browserActions.has(action) && principal.credentialClass !== "browser" ||
    roomAgentActions.has(action) && principal.credentialClass !== "room-agent") {
    throw new Error("FORBIDDEN");
  }
  return principal;
}
