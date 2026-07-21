"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LiveRoom, type LiveRoomView, type PresencePosition } from "@/components/live-room";
import { PixelOfficeGame } from "@/components/pixel-office-game";
import { ProjectionPanel } from "@/components/projection-panel";
import type { CollaborationProjection } from "@/lib/collab-projection";

const emptyRoom = (projection: CollaborationProjection): LiveRoomView => ({ connected: false, members: [], projection });

export function Office({ postSlug, postTitle, projection, onProjectionChange }: { postSlug: string; postTitle: string; projection: CollaborationProjection; onProjectionChange?: (projection: CollaborationProjection) => void }) {
  const [room, setRoom] = useState<LiveRoomView>(() => emptyRoom(projection));
  const [position, setPosition] = useState<PresencePosition>();
  const [fullscreen, setFullscreen] = useState(false);
  const projectionRef = useRef(projection);
  projectionRef.current = projection;
  const members = room.members.filter((member) => member.online);
  // LiveRoom maps the server's single agentPresence projection; only its working value can reach
  // this count, so browser clocks, pending commands, tasks, and transient claims never outrun it.
  const working = members.filter((member) => member.state === "working").length;
  const handleRoomChange = useCallback((next: LiveRoomView) => {
    const currentProjection=next.projection??projectionRef.current;
    setRoom({ ...next, projection: currentProjection });
    if(next.projection)onProjectionChange?.(next.projection);
  }, [onProjectionChange]);
  useEffect(() => { const sync=()=>setFullscreen(document.fullscreenElement?.id==="mission-office"); document.addEventListener("fullscreenchange",sync); return ()=>document.removeEventListener("fullscreenchange",sync); },[]);
  const toggleFullscreen = async () => { if (fullscreen) await document.exitFullscreen(); else await document.querySelector("#mission-office")?.requestFullscreen(); };

  return <div className="mission" id="mission-office">
    <div className="mission-hud">
      <strong>MISSION OFFICE</strong>
      <span>{room.connected ? `LIVE ${members.length}명 · ${working}명 작업 중` : "참여한 사람만 두더지로 등장"}</span>
      <button type="button" onClick={() => void toggleFullscreen().catch(() => undefined)}>{fullscreen ? "전체화면 닫기" : "전체화면"}</button>
    </div>
    <ProjectionPanel projection={room.projection ?? projection} surface="office" compact />
    <PixelOfficeGame members={members} controlledId={room.meId || ""} call={room.call} speech={room.speech} onMove={room.connected ? setPosition : undefined} />
    <div className="office-game-foot"><span>방향키 · 바닥 클릭으로 이동</span><span><i />{room.connected ? `지금 ${members.length}마리 접속 중` : "참여 후 내 두더지 등장"}</span></div>
    <LiveRoom postSlug={postSlug} postTitle={postTitle} onRoomChange={handleRoomChange} presencePosition={position} />
  </div>;
}

// ponytail: Phaser에는 승인된 실제 접속자만 전달한다. 좌우 두더지는 별도 장식 이미지다.
console.assert(emptyRoom({} as CollaborationProjection).members.length === 0, "empty office must not create placeholder moles");
