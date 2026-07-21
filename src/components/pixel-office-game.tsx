"use client";

import { useEffect, useRef, useState } from "react";
import type PhaserType from "phaser";
import type { CharacterCall, CharacterSpeech, LiveMember, PresencePosition } from "@/components/live-room";

type Props = {
  members: LiveMember[];
  controlledId: string;
  call?: CharacterCall;
  speech?: CharacterSpeech;
  onMove?: (position: PresencePosition) => void;
};
type Direction = "south" | "west" | "east" | "north";
type Point = { x: number; y: number };
type MoleVariant = "yellow-helmet" | "orange-lamp" | "bandana" | "green-scarf" | "headphones";
type MoleView = {
  container: PhaserType.GameObjects.Container;
  image: PhaserType.GameObjects.Sprite;
  name: PhaserType.GameObjects.Text;
  status: PhaserType.GameObjects.Text;
  speech: PhaserType.GameObjects.Text;
  speechUntil: number;
  member: LiveMember;
  target: PhaserType.Math.Vector2;
  variant: MoleVariant;
  direction: Direction;
  moving: boolean;
};
type Bridge = {
  syncMembers: (members: LiveMember[], controlledId: string, call?: CharacterCall, speech?: CharacterSpeech) => void;
  setReducedMotion: (reduced: boolean) => void;
};

const WIDTH = 1280;
const HEIGHT = 720;
const MOLE_VARIANTS: MoleVariant[] = ["yellow-helmet", "orange-lamp", "bandana", "green-scarf", "headphones"];
const PARTICIPANT_MOLES: MoleVariant[] = ["orange-lamp", "bandana", "green-scarf", "headphones"];
const MOLE_LABEL_COLOR: Record<MoleVariant, string> = {
  "yellow-helmet": "#fff3c4",
  "orange-lamp": "#ffe5cc",
  "bandana": "#ffe9df",
  "green-scarf": "#e9ffd0",
  "headphones": "#e2fff2",
};
const STATE_LABEL: Record<LiveMember["state"], string> = {
  idle: "대기 중", working: "작업 중", researching: "조사 중", meeting: "회의 중", error: "도움 필요", done: "완료",
};
const ZONES: Record<LiveMember["state"], Array<[number, number]>> = {
  idle: [[180, 525], [290, 585], [390, 515]],
  researching: [[170, 245], [310, 260], [420, 225]],
  working: [[835, 225], [1010, 250], [890, 370], [1070, 380]],
  meeting: [[530, 535], [640, 590], [745, 520]],
  error: [[1070, 535], [1150, 590]],
  done: [[630, 365], [690, 365]],
};

function hash(value: string) {
  let result = 0;
  for (const char of value) result = (result * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(result);
}

export function calledTargetDestination(source:Point,target:Point,callId:string):Point{
  let dx=target.x-source.x,dy=target.y-source.y;
  const length=Math.hypot(dx,dy);
  if(length){dx/=length;dy/=length;}else{dx=1;dy=0;}
  const rendezvous={
    x:Math.min(WIDTH-42,Math.max(42,source.x+dx*72)),
    y:Math.min(HEIGHT-38,Math.max(160,source.y+dy*72)),
  };
  if(Math.hypot(target.x-rendezvous.x,target.y-rendezvous.y)>12)return rendezvous;
  const preferred=hash(callId)%2?1:-1;
  const candidates=[preferred,-preferred].map((side)=>({
    x:Math.min(WIDTH-42,Math.max(42,rendezvous.x-dy*52*side)),
    y:Math.min(HEIGHT-38,Math.max(160,rendezvous.y+dx*52*side)),
  }));
  return Math.hypot(candidates[1].x-target.x,candidates[1].y-target.y)>Math.hypot(candidates[0].x-target.x,candidates[0].y-target.y)?candidates[1]:candidates[0];
}

function zonePoint(member: LiveMember, index: number): [number, number] {
  if (member.position) return [member.position.x * WIDTH, member.position.y * HEIGHT];
  const points = ZONES[member.state];
  return points[(hash(member.id) + index) % points.length];
}

function typing() {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.matches("input,textarea,select,[contenteditable='true']");
}

function moleVariant(member: LiveMember): MoleVariant {
  return member.role === "host" ? "yellow-helmet" : PARTICIPANT_MOLES[hash(member.id) % PARTICIPANT_MOLES.length];
}

function facing(dx: number, dy: number, fallback: Direction): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "west" : "east";
  if (Math.abs(dy) > 0) return dy < 0 ? "north" : "south";
  return fallback;
}

function shortSpeech(body: string) {
  const compact = body.replace(/\s+/g, " ").trim();
  return compact.length > 52 ? `${compact.slice(0, 51)}…` : compact;
}

export function PixelOfficeGame({ members, controlledId, call, speech, onMove }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef<Bridge | null>(null);
  const membersRef = useRef(members);
  const controlledRef = useRef(controlledId);
  const callRef = useRef(call);
  const speechRef = useRef(speech);
  const onMoveRef = useRef(onMove);
  const reducedMotionRef = useRef(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [playerPosition, setPlayerPosition] = useState<PresencePosition>({ x: .5, y: .5 });

  membersRef.current = members;
  controlledRef.current = controlledId;
  callRef.current = call;
  speechRef.current = speech;
  onMoveRef.current = onMove;

  useEffect(() => { bridgeRef.current?.syncMembers(members, controlledId, call, speech); }, [members, controlledId, call, speech]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { reducedMotionRef.current = media.matches; setReducedMotion(media.matches); bridgeRef.current?.setReducedMotion(media.matches); };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let game: PhaserType.Game | undefined;

    void import("phaser").then(({ default: Phaser }) => {
      if (cancelled || !mountRef.current) return;

      class OfficeScene extends Phaser.Scene implements Bridge {
        private moles = new Map<string, MoleView>();
        private cursor?: PhaserType.Types.Input.Keyboard.CursorKeys;
        private wasd?: Record<string, PhaserType.Input.Keyboard.Key>;
        private controlledId = "";
        private target?: PhaserType.Math.Vector2;
        private targetSource?: "pointer" | "idle" | "call";
        private nextRoamAt = 0;
        private lastCallId = "";
        private lastSpeechId = "";
        private lastPresenceAt = 0;
        private movingLastFrame = false;

        constructor() { super("office"); }

        preload() {
          this.load.image("mine-office-v1", "/assets/office/mine-office-v1.png");
          for (const variant of MOLE_VARIANTS) this.load.image(`mole-${variant}`, `/assets/agents/wedig-office-moles-v1/${variant}.png`);
        }

        create() {
          this.drawOffice();
          this.cursor = this.input.keyboard?.createCursorKeys();
          this.wasd = this.input.keyboard?.addKeys("W,A,S,D") as Record<string, PhaserType.Input.Keyboard.Key>;
          this.input.keyboard?.disableGlobalCapture();
          this.input.on("pointerdown", (pointer: PhaserType.Input.Pointer) => {
            if (!this.moles.has(this.controlledId)) return;
            const point = pointer.positionToCamera(this.cameras.main) as PhaserType.Math.Vector2;
            this.target = new Phaser.Math.Vector2(Phaser.Math.Clamp(point.x, 42, WIDTH - 42), Phaser.Math.Clamp(point.y, 160, HEIGHT - 38));
            this.targetSource = "pointer";
            this.scheduleRoam(5_000, 8_000);
            if(reducedMotionRef.current)this.setReducedMotion(true);
            mountRef.current?.focus();
          });
          this.syncMembers(membersRef.current, controlledRef.current, callRef.current, speechRef.current);
          this.setReducedMotion(reducedMotionRef.current);
          this.scheduleRoam();
          bridgeRef.current = this;
        }

        private drawOffice() {
          this.add.image(WIDTH / 2, HEIGHT / 2, "mine-office-v1").setDisplaySize(WIDTH, HEIGHT).setDepth(0);
          const label = (x: number, y: number, text: string) => this.add.text(x, y, text, { fontFamily: "monospace", fontSize: "13px", color: "#f6ffdf", backgroundColor: "#173c2dcc", fontStyle: "bold", padding: { x: 8, y: 5 } }).setDepth(5);
          label(75, 105, "📚 자료 조사"); label(760, 92, "💻 제작 구역"); label(520, 466, "● 회의");
        }

        private animate(mole: MoleView, moving: boolean) {
          if (mole.direction === "west") mole.image.setFlipX(true);
          if (mole.direction === "east") mole.image.setFlipX(false);
          if (mole.moving === moving) return;
          mole.moving = moving;
          this.tweens.killTweensOf(mole.image);
          mole.image.setY(0);
          if (reducedMotionRef.current) return;
          this.tweens.add({ targets: mole.image, y: moving ? -5 : -2, duration: moving ? 140 : 700, yoyo: true, repeat: -1, ease: "Linear" });
        }

        setReducedMotion(reduced: boolean) {
          for(const [id,mole] of this.moles){
            this.tweens.killTweensOf(mole.image);mole.image.setY(0);mole.moving=false;
            if(!reduced)continue;
            const destination=id===this.controlledId?this.target:mole.target;
            if(destination){mole.container.setPosition(destination.x,destination.y);mole.container.setDepth(destination.y+10);}
          }
          if(reduced){
            const controlled=this.moles.get(this.controlledId);
            this.target=undefined;this.targetSource=undefined;this.movingLastFrame=false;
            if(controlled)this.publishPosition(controlled);
          }
        }

        private publishPosition(mole: MoleView) {
          const position = { x: mole.container.x / WIDTH, y: mole.container.y / HEIGHT };
          setPlayerPosition(position);
          this.lastPresenceAt = this.time.now;
          onMoveRef.current?.(position);
        }

        private scheduleRoam(min = 4_000, max = 7_000) {
          this.nextRoamAt = this.time.now + Phaser.Math.Between(min, max);
        }

        private startIdleRoam(mole: MoleView) {
          const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
          const distance = Phaser.Math.Between(55, 125);
          this.target = new Phaser.Math.Vector2(
            Phaser.Math.Clamp(mole.container.x + Math.cos(angle) * distance, 42, WIDTH - 42),
            Phaser.Math.Clamp(mole.container.y + Math.sin(angle) * distance, 160, HEIGHT - 38),
          );
          this.targetSource = "idle";
        }

        private receiveCall(call?: CharacterCall) {
          if (!call) return;
          const source = this.moles.get(call.sourceId), target = this.moles.get(call.targetId);
          if (!source || !target) return;
          if (call.id === this.lastCallId) return;
          this.lastCallId = call.id;
          const destination = new Phaser.Math.Vector2(
            Phaser.Math.Clamp(call.destination.x*WIDTH,42,WIDTH-42),
            Phaser.Math.Clamp(call.destination.y*HEIGHT,160,HEIGHT-38),
          );
          if (call.sourceId !== this.controlledId) { source.target.copy(destination); return; }
          this.target = destination;
          this.targetSource = "call";
          this.scheduleRoam(7_000, 10_000);
          if(reducedMotionRef.current)this.setReducedMotion(true);
        }

        private receiveSpeech(speech?: CharacterSpeech) {
          if (!speech || speech.id === this.lastSpeechId) return;
          this.lastSpeechId = speech.id;
          const mole = this.moles.get(speech.memberId);
          if (!mole) return;
          mole.speech.setText(shortSpeech(speech.body)).setVisible(true);
          mole.speechUntil = this.time.now + 5_500;
        }

        syncMembers(next: LiveMember[], controlledId: string, call?: CharacterCall, speech?: CharacterSpeech) {
          this.controlledId = controlledId;
          const active = new Set(next.map((member) => member.id));
          for (const [id, mole] of this.moles) if (!active.has(id)) { mole.container.destroy(true); this.moles.delete(id); }
          next.forEach((member, index) => {
            const variant = moleVariant(member);
            let mole = this.moles.get(member.id);
            if (!mole) {
              const [x, y] = zonePoint(member, index);
              const shadow = this.add.ellipse(0, -4, 68, 16, 0x122419, .32);
              const image = this.add.sprite(0, 0, `mole-${variant}`).setOrigin(.5, 1).setDisplaySize(96, 88);
              const name = this.add.text(0, 5, member.displayName, { fontFamily: "monospace", fontSize: "16px", color: "#173024", backgroundColor: MOLE_LABEL_COLOR[variant], fontStyle: "bold", padding: { x: 9, y: 4 } }).setOrigin(.5, 0);
              const status = this.add.text(0, 35, STATE_LABEL[member.state], { fontFamily: "monospace", fontSize: "14px", color: "#e9ffd0", backgroundColor: "#254634", padding: { x: 8, y: 3 } }).setOrigin(.5, 0);
              const bubble = this.add.text(0, -112, "", { fontFamily: "monospace", fontSize: "18px", color: "#173024", backgroundColor: "#fffbe8f5", fontStyle: "bold", align: "center", padding: { x: 12, y: 9 }, wordWrap: { width: 280 } }).setOrigin(.5, 1).setVisible(false);
              const container = this.add.container(x, y, [shadow, image, name, status, bubble]).setDepth(y + 10);
              mole = { container, image, name, status, speech: bubble, speechUntil: 0, member, target: new Phaser.Math.Vector2(x, y), variant, direction: "south", moving: true }; this.moles.set(member.id, mole);
              this.animate(mole, false);
              if (member.id === controlledId) { const position = { x: x / WIDTH, y: y / HEIGHT }; setPlayerPosition(position); onMoveRef.current?.(position); }
            }
            mole.member = member;
            mole.name.setText(`${member.displayName}${member.role === "host" ? " ★" : ""}`);
            mole.status.setText(member.online ? `${STATE_LABEL[member.state]} · ${(member.detail || member.agentLabel).slice(0, 18)}` : "자리 비움");
            mole.container.setAlpha(member.online ? 1 : .48);
            if (member.id === controlledId) {
              if (member.state !== "idle" && this.targetSource === "idle") { this.target = undefined; this.targetSource = undefined; }
              const position = { x: mole.container.x / WIDTH, y: mole.container.y / HEIGHT };
              setPlayerPosition(position);
              return;
            }
            const [x, y] = zonePoint(member, index);
            mole.target.set(x, y);
          });
          this.receiveCall(call);
          this.receiveSpeech(speech);
          if(reducedMotionRef.current)this.setReducedMotion(true);
        }

        update(_time: number, delta: number) {
          for (const [id, remote] of this.moles) {
            if (remote.speech.visible && this.time.now >= remote.speechUntil) remote.speech.setVisible(false);
            if (id === this.controlledId) continue;
            // A disconnected mole keeps its last canonical position instead of walking, so reconnect never fabricates activity.
            if (!remote.member.online) { this.animate(remote, false); continue; }
            const distance = Phaser.Math.Distance.Between(remote.container.x, remote.container.y, remote.target.x, remote.target.y);
            if (distance > .5) {
              const amount = 1 - Math.exp(-Math.min(delta, 34) / 95);
              remote.direction = facing(remote.target.x - remote.container.x, remote.target.y - remote.container.y, remote.direction);
              this.animate(remote, true);
              remote.container.x = Phaser.Math.Linear(remote.container.x, remote.target.x, amount);
              remote.container.y = Phaser.Math.Linear(remote.container.y, remote.target.y, amount);
              remote.container.setDepth(remote.container.y + 10);
            } else this.animate(remote, false);
          }
          const mole = this.moles.get(this.controlledId);
          if (!mole) return;
          const isTyping = typing();
          if (isTyping) {
            if (this.movingLastFrame) this.publishPosition(mole);
            this.movingLastFrame = false; this.animate(mole, false); return;
          }
          if(reducedMotionRef.current){
            if(this.movingLastFrame)this.publishPosition(mole);
            this.movingLastFrame=false;this.animate(mole,false);return;
          }
          const left = !isTyping && !!(this.cursor?.left.isDown || this.wasd?.A.isDown);
          const right = !isTyping && !!(this.cursor?.right.isDown || this.wasd?.D.isDown);
          const up = !isTyping && !!(this.cursor?.up.isDown || this.wasd?.W.isDown);
          const down = !isTyping && !!(this.cursor?.down.isDown || this.wasd?.S.isDown);
          const direction = new Phaser.Math.Vector2(Number(right) - Number(left), Number(down) - Number(up));
          if (direction.lengthSq()) { direction.normalize(); this.target = undefined; this.targetSource = undefined; this.scheduleRoam(5_000, 8_000); }
          else if (this.target) {
            direction.copy(this.target).subtract(new Phaser.Math.Vector2(mole.container.x, mole.container.y));
            if (direction.length() < 7) { this.target = undefined; this.targetSource = undefined; this.scheduleRoam(); direction.set(0, 0); } else direction.normalize();
          } else if (!reducedMotionRef.current && mole.member.state === "idle" && this.time.now >= this.nextRoamAt) {
            this.startIdleRoam(mole);
            direction.copy(this.target!).subtract(new Phaser.Math.Vector2(mole.container.x, mole.container.y)).normalize();
          }
          if (!direction.lengthSq()) {
            if (this.movingLastFrame) this.publishPosition(mole);
            this.movingLastFrame = false; this.animate(mole, false); return;
          }
          this.movingLastFrame = true;
          mole.direction = facing(direction.x, direction.y, mole.direction);
          this.animate(mole, true);
          const distance = 250 * Math.min(delta, 34) / 1000;
          mole.container.x = Phaser.Math.Clamp(mole.container.x + direction.x * distance, 42, WIDTH - 42);
          mole.container.y = Phaser.Math.Clamp(mole.container.y + direction.y * distance, 160, HEIGHT - 38);
          mole.container.setDepth(mole.container.y + 10);
          const position = { x: mole.container.x / WIDTH, y: mole.container.y / HEIGHT };
          setPlayerPosition(position);
          if (this.time.now - this.lastPresenceAt > 140) this.publishPosition(mole);
        }
      }

      game = new Phaser.Game({
        type: Phaser.AUTO, parent: mountRef.current, width: WIDTH, height: HEIGHT, transparent: true, pixelArt: true,
        render: { antialias: false, roundPixels: true }, scene: OfficeScene,
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      });
    });

    return () => { cancelled = true; bridgeRef.current = null; game?.destroy(true); };
  }, []);

  return <div className="pixel-office" ref={mountRef} tabIndex={0} aria-label="공용 AI 두더지 사무실" data-testid="pixel-office-game" data-controlled-id={controlledId} data-player-x={playerPosition.x.toFixed(4)} data-player-y={playerPosition.y.toFixed(4)} data-speech-id={speech?.id || ""} data-reduced-motion={String(reducedMotion)}>
    <output className="sr-only" data-testid="host-cat">내 두더지 위치 {playerPosition.x.toFixed(3)}, {playerPosition.y.toFixed(3)}</output>
    {speech && <output className="sr-only" data-testid="office-speech">{members.find((member) => member.id === speech.memberId)?.displayName}: {shortSpeech(speech.body)}</output>}
    {members.map((member) => <span className="sr-only" data-testid="live-office-cat" data-state={member.state} data-member-x={member.position?.x.toFixed(4)} data-member-y={member.position?.y.toFixed(4)} key={member.id}>{member.displayName} {STATE_LABEL[member.state]}</span>)}
  </div>;
}

// ponytail: 소규모 수업 MVP는 Arcade 충돌 대신 화면 경계만 사용한다. 가구 충돌이 필요해지면 tilemap collision layer로 교체한다.
console.assert(zonePoint({ id: "proof", displayName: "검증", agentLabel: "AI", online: true, state: "working" }, 0)[0] > 700, "working zone routing failed");
