import type { AgentState } from "@/lib/collab-store";

export type RoomPresenceEvent = {
  type: "presence";
  memberId: string;
  state?: AgentState;
  detail?: string;
  position?: { x: number; y: number } | null;
  lastSeenAt: string;
};
type Listener = (event: RoomPresenceEvent) => void;
type HubGlobal = typeof globalThis & {
  __openCollabRoomListeners?: Map<string, Set<Listener>>;
  __openCollabPresenceWrites?: Map<string, { start: number; count: number }>;
};

const shared = globalThis as HubGlobal;
const listeners = shared.__openCollabRoomListeners ??= new Map();
const writes = shared.__openCollabPresenceWrites ??= new Map();

export function publishRoomEvent(roomId: string, event: RoomPresenceEvent) {
  for (const listener of listeners.get(roomId) ?? []) listener(event);
}

export function subscribeRoomEvents(roomId: string, listener: Listener) {
  const room = listeners.get(roomId) ?? new Set<Listener>();
  if (room.size >= 100) throw new Error("ROOM_STREAM_LIMIT");
  room.add(listener); listeners.set(roomId, room);
  return () => { room.delete(listener); if (!room.size) listeners.delete(roomId); };
}

export function allowPresenceWrite(memberId: string, now = Date.now()) {
  const current = writes.get(memberId);
  if (!current || now - current.start >= 1_000) { writes.set(memberId, { start: now, count: 1 }); return true; }
  current.count += 1;
  return current.count <= 10;
}

// ponytail: 단일 Next LAN 서버의 in-memory SSE hub다. 다중 인스턴스 배포 시 Redis pub/sub로 교체한다.
console.assert(allowPresenceWrite("room-events-proof", 0) && allowPresenceWrite("room-events-proof", 100), "presence limiter failed");
