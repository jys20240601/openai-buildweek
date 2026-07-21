import { createHash } from "node:crypto";

export type MentionMember = {
  id: string;
  displayName: string;
  membershipStatus: string;
  removedAt?: string | null;
};
export type OfficePosition = { x: number; y: number };
export type OfficePermille = { x: number; y: number };
export type MovementIntentView = {
  id: string;
  messageId: string;
  sourceMemberId: string;
  targetMemberId: string;
  destination: OfficePosition;
};

const MIN_X_PERMILLE = 33;
const MAX_X_PERMILLE = 967;
const MIN_Y_PERMILLE = 222;
const MAX_Y_PERMILLE = 947;
const WORD_CHARACTER = /[\p{L}\p{N}_]/u;

const boundedInteger = (value: number, minimum: number, maximum: number) => {
  if (!Number.isFinite(value)) throw new Error("INVALID_POSITION");
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
};

export function officePositionToPermille(position: OfficePosition): OfficePermille {
  return {
    x: boundedInteger(position.x * 1000, MIN_X_PERMILLE, MAX_X_PERMILLE),
    y: boundedInteger(position.y * 1000, MIN_Y_PERMILLE, MAX_Y_PERMILLE),
  };
}

export function permilleToOfficePosition(position: OfficePermille): OfficePosition {
  if (!Number.isSafeInteger(position.x) || !Number.isSafeInteger(position.y)
    || position.x < MIN_X_PERMILLE || position.x > MAX_X_PERMILLE
    || position.y < MIN_Y_PERMILLE || position.y > MAX_Y_PERMILLE) throw new Error("INVALID_POSITION");
  return { x: position.x / 1000, y: position.y / 1000 };
}

function exactMentionOffsets(body: string, displayName: string) {
  const needle = `@${displayName}`, offsets: number[] = [];
  let cursor = 0;
  while (cursor <= body.length - needle.length) {
    const start = body.indexOf(needle, cursor);
    if (start < 0) break;
    const before = start > 0 ? body[start - 1] : "";
    const after = body[start + needle.length] || "";
    if ((!before || !WORD_CHARACTER.test(before)) && (!after || !WORD_CHARACTER.test(after))) offsets.push(start);
    cursor = start + Math.max(1, needle.length);
  }
  return offsets;
}

export function resolveExactMention(body: string, sourceMemberId: string, members: readonly MentionMember[]) {
  const normalizedBody = body.normalize("NFC");
  const groups = new Map<string, MentionMember[]>();
  for (const member of members) {
    if (member.membershipStatus !== "approved" || member.removedAt) continue;
    const displayName = member.displayName.normalize("NFC");
    if (!displayName) continue;
    groups.set(displayName, [...groups.get(displayName) || [], member]);
  }
  const matches: Array<{ offset: number; displayName: string; members: MentionMember[] }> = [];
  for (const [displayName, candidates] of groups) {
    for (const offset of exactMentionOffsets(normalizedBody, displayName)) matches.push({ offset, displayName, members: candidates });
  }
  if (!matches.length) return null;
  const longestAtOffset = new Map<number, typeof matches[number]>();
  for (const match of matches) {
    const current = longestAtOffset.get(match.offset);
    if (!current || [...match.displayName].length > [...current.displayName].length) longestAtOffset.set(match.offset, match);
  }
  const targets = new Set<string>();
  for (const match of longestAtOffset.values()) {
    if (match.members.length !== 1) return null;
    targets.add(match.members[0].id);
  }
  if (targets.size !== 1) return null;
  const [target] = targets;
  return target === sourceMemberId ? null : target;
}

export function deriveMentionMovement(input: { roomId: string; messageId: string; sourceMemberId: string; targetMemberId: string }): MovementIntentView {
  const seed = [input.roomId, input.messageId, input.sourceMemberId, input.targetMemberId].join("\0");
  const digest = createHash("sha256").update(seed, "utf8").digest();
  const x = MIN_X_PERMILLE + digest.readUInt32BE(0) % (MAX_X_PERMILLE - MIN_X_PERMILLE + 1);
  const y = MIN_Y_PERMILLE + digest.readUInt32BE(4) % (MAX_Y_PERMILLE - MIN_Y_PERMILLE + 1);
  return {
    id: `movement:${createHash("sha256").update(`intent\0${seed}`, "utf8").digest("hex").slice(0, 32)}`,
    messageId: input.messageId,
    sourceMemberId: input.sourceMemberId,
    targetMemberId: input.targetMemberId,
    destination: permilleToOfficePosition({ x, y }),
  };
}
