import type { DatabaseSync } from "node:sqlite";
import { authorizeAction } from "@/lib/collab-policy";
import { snapshot, type RoomAuth } from "@/lib/collab-store";
import { database } from "@/lib/db";
import { readRoomEventRange, type RoomEvent, type RoomEventType } from "@/lib/room-event-store";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
type Scalar = string | number | boolean | null;

export type TimelineSummaryKey = `timeline.${RoomEventType}`;
export type TimelineIdentity = { id: string; displayName: string | null };
export type TimelineTarget = { kind: string; id: string; label: string | null };
export type TimelineCause = { id: string; sequence: number; type: RoomEventType; targetKind: string; targetId: string };
export type CausalTimelineItem = {
  id: string;
  sequence: number;
  type: RoomEventType;
  summaryKey: TimelineSummaryKey;
  summaryArgs: Record<string, Scalar>;
  actor: TimelineIdentity | null;
  target: TimelineTarget;
  targetMember: TimelineIdentity | null;
  targetId: string;
  causeEventId: string | null;
  cause: TimelineCause | null;
  correlationId: string | null;
  body?: string;
  speechKind?: string | null;
  createdAt: string;
};

const text = (value: Value | undefined) => value == null ? "" : String(value);

function memberIdentity(connection: DatabaseSync, roomId: string, memberId: string | null): TimelineIdentity | null {
  if (!memberId) return null;
  const row = connection.prepare("SELECT id,display_name FROM members WHERE room_id=? AND id=?").get(roomId, memberId) as Row | undefined;
  return row ? { id: text(row.id), displayName: text(row.display_name) || null } : { id: memberId, displayName: null };
}

function targetLabel(connection: DatabaseSync, roomId: string, event: RoomEvent) {
  const queries: Record<string, string> = {
    room: "SELECT title label FROM rooms WHERE id=? AND id=?",
    member: "SELECT display_name label FROM members WHERE room_id=? AND id=?",
    message: "SELECT m.display_name label FROM messages x JOIN members m ON m.id=x.member_id WHERE x.room_id=? AND x.id=?",
    task: "SELECT title label FROM tasks WHERE room_id=? AND id=?",
    artifact: "SELECT original_name label FROM artifacts WHERE room_id=? AND id=?",
    run: "SELECT m.display_name label FROM agent_runs r JOIN members m ON m.id=r.member_id WHERE r.room_id=? AND r.id=?",
  };
  const query = queries[event.targetType];
  if (!query) return null;
  const row = connection.prepare(query).get(roomId, event.targetId) as Row | undefined;
  return text(row?.label) || null;
}

function causeView(connection: DatabaseSync, roomId: string, eventId: string | null): TimelineCause | null {
  if (!eventId) return null;
  const row = connection.prepare("SELECT id,sequence,event_type,target_type,target_id FROM room_events WHERE room_id=? AND id=?").get(roomId, eventId) as Row | undefined;
  return row ? {
    id: text(row.id), sequence: Number(row.sequence), type: text(row.event_type) as RoomEventType,
    targetKind: text(row.target_type), targetId: text(row.target_id),
  } : null;
}

function timelineItem(connection: DatabaseSync, roomId: string, event: RoomEvent): CausalTimelineItem {
  const item: CausalTimelineItem = {
    id: event.id,
    sequence: event.sequence,
    type: event.type,
    summaryKey: `timeline.${event.type}`,
    summaryArgs: { ...event.payload },
    actor: memberIdentity(connection, roomId, event.actorMemberId),
    target: { kind: event.targetType, id: event.targetId, label: targetLabel(connection, roomId, event) },
    targetMember: memberIdentity(connection, roomId, event.targetMemberId),
    targetId: event.targetId,
    causeEventId: event.causeEventId,
    cause: causeView(connection, roomId, event.causeEventId),
    correlationId: event.correlationId,
    createdAt: event.createdAt,
  };
  if (event.type === "message.created") {
    const message = connection.prepare("SELECT body,speech_kind FROM messages WHERE room_id=? AND id=?").get(roomId, event.targetId) as Row | undefined;
    if (message) {
      item.body = text(message.body);
      item.speechKind = text(message.speech_kind) || null;
    }
  }
  return item;
}

export function readCausalTimeline(
  auth: RoomAuth,
  input: { afterSequence?: unknown; limit?: number },
  connection: DatabaseSync = database(),
  snapshotRead: () => unknown = () => snapshot(auth),
) {
  authorizeAction(auth, "room.read");
  const ownsTransaction = !connection.isTransaction;
  if (ownsTransaction) connection.exec("BEGIN");
  try {
    const range = readRoomEventRange(auth.roomId, {
      after: input.afterSequence,
      limit: input.limit,
      viewer: { memberId: auth.memberId, role: auth.role },
    }, snapshotRead, connection);
    const result = range.kind === "repair" ? range : {
      kind: "events" as const,
      items: range.events.map((event) => timelineItem(connection, auth.roomId, event)),
      latestSequence: range.latestSequence,
      hasMore: range.hasMore,
    };
    if (ownsTransaction) connection.exec("COMMIT");
    return result;
  } catch (error) {
    if (ownsTransaction) try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}
