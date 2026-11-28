import * as THREE from 'three';
import { WEAPON, type EntityState } from '@ace-brawl/shared';

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export interface LeadTarget {
  id: string;
  pos: THREE.Vector3;
  velocity: THREE.Vector3;
  alive: boolean;
}

export interface LeadResult {
  target: LeadTarget | null;
  intercept: THREE.Vector3 | null;
  screen: ScreenPoint;
  magnet: number;
}

export interface ThreatSource {
  id: string;
  pos: THREE.Vector3;
  alive: boolean;
}

export interface ScoreEntry {
  name: string;
  kills: number;
  deaths: number;
  colorIndex: number;
  isLocal: boolean;
}

export interface StandingEntry {
  name: string;
  kills: number;
  deaths: number;
}

export interface LobbyRoom {
  code: string;
  hostName: string;
  players: number;
}

const _toTarget = new THREE.Vector3();
const _predicted = new THREE.Vector3();
const _intercept = new THREE.Vector3();
const _project = new THREE.Vector3();
const _leadDir = new THREE.Vector3();
const _viewDir = new THREE.Vector3();
const _invQuat = new THREE.Quaternion();
const THREAT_COUNT = 12;

const STYLE = `
#hud { font-family: 'Trebuchet MS', system-ui, sans-serif; color: #eaf7ff; text-shadow: 0 1px 3px #06263d; }
#aim-reticle {
  position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border: 2px solid rgba(255,255,255,.92); border-radius: 50%;
  box-shadow: 0 0 0 1px rgba(6,38,61,.65), inset 0 0 8px rgba(127,233,255,.3);
}
#aim-reticle::before, #aim-reticle::after {
  content: ''; position: absolute; background: rgba(255,255,255,.92);
}
#aim-reticle::before { left: 50%; top: -9px; width: 2px; height: 8px; margin-left: -1px; }
#aim-reticle::after { top: 50%; left: -9px; height: 2px; width: 8px; margin-top: -1px; }
#nose-crosshair {
  position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px;
  border: 1.5px solid rgba(255,120,90,.95); border-radius: 50%;
}
#nose-crosshair::before, #nose-crosshair::after {
  content: ''; position: absolute; background: rgba(255,120,90,.95);
}
#nose-crosshair::before { left: 50%; top: -6px; width: 1.5px; height: 5px; }
#nose-crosshair::after { top: 50%; left: -6px; height: 1.5px; width: 5px; }
#flight-panel { position: absolute; left: 28px; bottom: 26px; width: 230px; }
#speed-value { font-weight: 700; }
#speed-readout { font-size: 34px; font-weight: 700; letter-spacing: 1px; line-height: 1; }
#speed-readout small { font-size: 12px; font-weight: 400; opacity: .75; letter-spacing: 2px; }
.meter { height: 8px; margin-top: 9px; background: rgba(4,30,50,.45); border: 1px solid rgba(255,255,255,.28); }
.meter > i { display: block; height: 100%; width: 50%; transition: width 80ms linear; }
#throttle-fill { background: linear-gradient(90deg, #ffd24d, #ff8c42); }
#boost-fill { background: linear-gradient(90deg, #4de1e1, #7fe9ff); }
.meter-label { margin-top: 3px; font-size: 10px; letter-spacing: 2px; opacity: .7; }
#hint { position: absolute; bottom: 22px; left: 50%; transform: translateX(-50%); font-size: 11px; letter-spacing: 1.5px; opacity: .62; white-space: nowrap; }
#lead-pip {
  position: absolute; width: 18px; height: 18px; margin: -9px 0 0 -9px;
  border: 2px solid #ffe066; transform: rotate(45deg);
  box-shadow: 0 0 9px rgba(255,224,102,.8);
}
#lead-pip::after { content: ''; position: absolute; inset: 4px; background: #ffe066; }
#hitmarker {
  position: absolute; left: 50%; top: 50%; margin: -16px 0 0 -16px;
  width: 32px; height: 32px; font-size: 30px; line-height: 32px; text-align: center;
  color: #fff; opacity: 0; transition: opacity 70ms linear;
}
#timer {
  position: absolute; top: 16px; left: 50%; transform: translateX(-50%);
  font-size: 30px; font-weight: 700; letter-spacing: 4px;
  padding: 4px 18px; background: rgba(6,32,54,.28); border: 1px solid rgba(255,255,255,.18);
}
#scoreboard { position: absolute; top: 74px; left: 50%; transform: translateX(-50%); min-width: 190px; font-size: 12px; }
.score-row { display: flex; justify-content: space-between; gap: 18px; padding: 2px 8px; background: rgba(6,32,54,.26); margin-bottom: 2px; }
.score-row.local { background: rgba(255,210,77,.24); }
.score-row span:last-child { opacity: .85; }
#killfeed { position: absolute; top: 74px; right: 28px; text-align: right; font-size: 13px; }
.kill-row { padding: 4px 9px; margin-bottom: 4px; background: rgba(6,32,54,.42); border-right: 2px solid #ff8c42; transition: opacity 400ms linear; }
.threat {
  position: absolute; width: 0; height: 0; margin: -8px 0 0 -9px;
  border-left: 9px solid transparent; border-right: 9px solid transparent;
  border-bottom: 16px solid #ff5b5b; filter: drop-shadow(0 0 4px rgba(255,60,60,.8));
}
#overlay {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  pointer-events: auto; background: radial-gradient(circle at 50% 45%, rgba(6,40,70,.12), rgba(4,24,44,.72));
}
#overlay .card { text-align: center; padding: 38px 52px; background: rgba(5,30,52,.72); border: 1px solid rgba(255,255,255,.22); box-shadow: 0 20px 60px rgba(0,0,0,.35); }
#overlay h1 { margin: 0 0 4px; font-size: 64px; letter-spacing: 8px; color: #ffe066; text-shadow: 0 5px 0 #b35c2e, 0 10px 26px rgba(0,0,0,.5); }
#overlay .tagline { margin: 0 0 26px; font-size: 12px; letter-spacing: 5px; opacity: .75; }
#overlay input { font: inherit; font-size: 16px; padding: 10px 14px; width: 230px; border: 1px solid rgba(255,255,255,.4); background: rgba(255,255,255,.1); color: #fff; outline: none; }
#overlay button { font: inherit; font-size: 16px; font-weight: 700; letter-spacing: 3px; padding: 10px 26px; margin-left: 8px; border: 0; background: #ff8c42; color: #241203; cursor: pointer; }
#overlay button:hover { background: #ffd24d; }
#podium h2 { margin: 0 0 18px; font-size: 34px; letter-spacing: 5px; color: #ffe066; }
.podium-row { display: flex; justify-content: space-between; gap: 40px; font-size: 15px; padding: 5px 12px; background: rgba(255,255,255,.08); margin-bottom: 4px; }
.podium-row.mvp { background: rgba(255,210,77,.3); }
#podium-count { margin-top: 18px; font-size: 13px; letter-spacing: 3px; opacity: .8; }
#room-badge {
  position: absolute; top: 18px; left: 24px; padding: 6px 12px;
  background: rgba(6,32,54,.42); border: 1px solid rgba(255,255,255,.22);
  font-size: 13px; letter-spacing: 2px; pointer-events: auto;
}
#room-badge button { font: inherit; font-size: 11px; margin-left: 10px; border: 0; background: #4de1e1; color: #06263d; cursor: pointer; padding: 2px 7px; }
#room-list { margin-top: 16px; max-height: 180px; overflow-y: auto; }
.lobby-row { display: flex; justify-content: space-between; gap: 20px; padding: 6px 10px; margin-bottom: 4px; background: rgba(255,255,255,.09); cursor: pointer; font-size: 13px; }
.lobby-row:hover { background: rgba(255,210,77,.28); }
.lobby-empty { font-size: 12px; opacity: .6; }
`;

/** Owns every DOM overlay: reticles, meters, match UI, threats and menus. */
export class HUDManager {
  private readonly aim: HTMLElement;
  private readonly nose: HTMLElement;
  private readonly leadPip: HTMLElement;
  private readonly hitmarker: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly throttleFill: HTMLElement;
  private readonly boostFill: HTMLElement;
  private readonly timer: HTMLElement;
  private readonly roomBadge: HTMLElement;
  private readonly scoreboard: HTMLElement;
  private readonly killfeed: HTMLElement;
  private readonly overlay: HTMLElement;
  private roomList: HTMLElement | null = null;
  private currentRooms: LobbyRoom[] = [];
  private nameGetter: () => string = () => 'Pilot';
  private joinHandler: (name: string, code: string) => void = () => {};
  private readonly threats: HTMLElement[] = [];
  private readonly feedRows: { el: HTMLElement; life: number }[] = [];
  private hitTimer = 0;

  constructor(container: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    this.aim = this.make(container, 'div', 'aim-reticle');
    this.nose = this.make(container, 'div', 'nose-crosshair');
    this.leadPip = this.make(container, 'div', 'lead-pip');
    this.leadPip.style.display = 'none';
    this.hitmarker = this.make(container, 'div', 'hitmarker');
    this.hitmarker.textContent = '✕';

    const threatLayer = this.make(container, 'div', 'threats');
    for (let i = 0; i < THREAT_COUNT; i++) {
      const el = this.make(threatLayer, 'div', `threat-${i}`);
      el.className = 'threat';
      el.style.display = 'none';
      this.threats.push(el);
    }

    this.timer = this.make(container, 'div', 'timer');
    this.timer.style.display = 'none';
    this.roomBadge = this.make(container, 'div', 'room-badge');
    this.roomBadge.style.display = 'none';
    this.scoreboard = this.make(container, 'div', 'scoreboard');
    this.killfeed = this.make(container, 'div', 'killfeed');

    const panel = this.make(container, 'div', 'flight-panel');
    const speed = this.make(panel, 'div', 'speed-readout');
    this.speedValue = this.make(speed, 'span', 'speed-value');
    const unit = document.createElement('small');
    unit.textContent = ' M/S';
    speed.appendChild(unit);
    const throttle = this.make(panel, 'div', 'meter');
    this.throttleFill = this.make(throttle, 'i', 'throttle-fill');
    this.make(panel, 'div', 'meter-label').textContent = 'THROTTLE';
    const boost = this.make(panel, 'div', 'meter');
    this.boostFill = this.make(boost, 'i', 'boost-fill');
    this.make(panel, 'div', 'meter-label').textContent = 'AFTERBURNER';

    this.make(container, 'div', 'hint').textContent =
      'MOUSE  AIM   ·   W / S  THROTTLE   ·   A / D  ROLL   ·   SPACE  BOOST   ·   LEFT CLICK  FIRE';

    this.overlay = this.make(container, 'div', 'overlay');
  }

  private make(parent: HTMLElement, tag: string, id: string): HTMLElement {
    const el = document.createElement(tag);
    el.id = id;
    parent.appendChild(el);
    return el;
  }

  showTitle(
    onCreate: (name: string) => void,
    onJoin: (name: string, code: string) => void,
    initialCode = '',
  ): void {
    this.overlay.innerHTML = '';
    this.overlay.style.display = 'flex';
    const card = document.createElement('div');
    card.className = 'card';
    const title = document.createElement('h1');
    title.textContent = 'ACE BRAWL';
    const tagline = document.createElement('p');
    tagline.className = 'tagline';
    tagline.textContent = 'SKY PIRATE DOGFIGHTING · PEER-TO-PEER';

    const nameRow = document.createElement('div');
    const nameInput = document.createElement('input');
    nameInput.maxLength = 16;
    nameInput.placeholder = 'PILOT NAME';
    nameInput.value = `Pilot${Math.floor(1000 + Math.random() * 9000)}`;
    const createButton = document.createElement('button');
    createButton.textContent = 'CREATE ROOM';
    nameRow.append(nameInput, createButton);

    const joinRow = document.createElement('div');
    joinRow.style.marginTop = '12px';
    const codeInput = document.createElement('input');
    codeInput.maxLength = 120;
    codeInput.placeholder = 'ROOM CODE';
    codeInput.value = initialCode;
    const joinButton = document.createElement('button');
    joinButton.textContent = 'JOIN';
    joinRow.append(codeInput, joinButton);

    const name = (): string => nameInput.value.trim().slice(0, 16) || 'Pilot';
    this.nameGetter = name;
    this.joinHandler = onJoin;
    createButton.addEventListener('click', () => {
      this.hideOverlay();
      onCreate(name());
    });
    joinButton.addEventListener('click', () => {
      this.hideOverlay();
      onJoin(name(), codeInput.value);
    });
    const onEnter = (event: KeyboardEvent, action: () => void): void => {
      if (event.key === 'Enter') action();
    };
    nameInput.addEventListener('keydown', (event) => onEnter(event, () => createButton.click()));
    codeInput.addEventListener('keydown', (event) => onEnter(event, () => joinButton.click()));

    const hint = document.createElement('p');
    hint.className = 'tagline';
    hint.style.margin = '18px 0 0';
    hint.textContent = 'HOST A MATCH OR ENTER A FRIEND’S CODE';

    this.roomList = document.createElement('div');
    this.roomList.id = 'room-list';

    card.append(title, tagline, nameRow, joinRow, hint, this.roomList);
    this.overlay.appendChild(card);
    this.renderRooms();
    nameInput.focus();
  }

  setRooms(rooms: readonly LobbyRoom[]): void {
    this.currentRooms = [...rooms];
    this.renderRooms();
  }

  private renderRooms(): void {
    if (!this.roomList) return;
    this.roomList.innerHTML = '';
    if (this.currentRooms.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lobby-empty';
      empty.textContent = 'NO OPEN ROOMS YET — CREATE ONE';
      this.roomList.appendChild(empty);
      return;
    }
    for (const room of this.currentRooms) {
      const row = document.createElement('div');
      row.className = 'lobby-row';
      const left = document.createElement('span');
      left.textContent = `${room.code}  ·  ${room.hostName}`;
      const right = document.createElement('span');
      right.textContent = `${room.players} PILOT${room.players === 1 ? '' : 'S'}  →`;
      row.append(left, right);
      row.addEventListener('click', () => this.joinHandler(this.nameGetter(), room.code));
      this.roomList.appendChild(row);
    }
  }

  setRoomCode(code: string): void {
    this.roomBadge.style.display = 'block';
    this.roomBadge.textContent = `ROOM ${code}`;
    const button = document.createElement('button');
    button.textContent = 'COPY LINK';
    button.addEventListener('click', () => {
      const link = `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;
      void navigator.clipboard?.writeText(link);
      button.textContent = 'COPIED';
    });
    this.roomBadge.appendChild(button);
  }

  showPodium(standings: readonly StandingEntry[], countdownMs: number): void {
    this.overlay.innerHTML = '';
    this.overlay.style.display = 'flex';
    const card = document.createElement('div');
    card.className = 'card';
    const heading = document.createElement('h2');
    heading.textContent = 'MATCH OVER';
    card.appendChild(heading);
    const top = standings.slice(0, 5);
    top.forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = `podium-row${i === 0 ? ' mvp' : ''}`;
      const left = document.createElement('span');
      left.textContent = `${i === 0 ? 'MVP  ' : `${i + 1}.  `}${entry.name}`;
      const right = document.createElement('span');
      right.textContent = `${entry.kills} K  /  ${entry.deaths} D`;
      row.append(left, right);
      card.appendChild(row);
    });
    const count = document.createElement('div');
    count.id = 'podium-count';
    count.textContent = `NEXT MATCH IN ${Math.ceil(countdownMs / 1000)}s`;
    card.appendChild(count);
    this.overlay.appendChild(card);
  }

  updatePodiumCountdown(countdownMs: number): void {
    const count = document.getElementById('podium-count');
    if (count) count.textContent = `NEXT MATCH IN ${Math.max(0, Math.ceil(countdownMs / 1000))}s`;
  }

  hideOverlay(): void {
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = '';
  }

  updateMatch(remainingMs: number, players: readonly EntityState[], localId: string): void {
    this.timer.style.display = 'block';
    const total = Math.max(0, Math.ceil(remainingMs / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    this.timer.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;

    const sorted = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).slice(0, 5);
    this.scoreboard.innerHTML = '';
    for (const player of sorted) {
      const row = document.createElement('div');
      row.className = `score-row${player.id === localId ? ' local' : ''}`;
      const left = document.createElement('span');
      left.textContent = player.name;
      const right = document.createElement('span');
      right.textContent = `${player.kills} / ${player.deaths}`;
      row.append(left, right);
      this.scoreboard.appendChild(row);
    }
  }

  addKill(killerName: string, victimName: string): void {
    const row = document.createElement('div');
    row.className = 'kill-row';
    row.textContent = `${killerName}  ✈  ${victimName}`;
    this.killfeed.appendChild(row);
    this.feedRows.push({ el: row, life: 5 });
  }

  update(cursorX: number, cursorY: number, nose: ScreenPoint, speed: number, throttle: number, boost: number): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.aim.style.transform = `translate(${(cursorX * 0.5 + 0.5) * w}px, ${(0.5 - cursorY * 0.5) * h}px)`;
    this.nose.style.display = nose.visible ? 'block' : 'none';
    if (nose.visible) {
      this.nose.style.transform = `translate(${(nose.x * 0.5 + 0.5) * w}px, ${(0.5 - nose.y * 0.5) * h}px)`;
    }
    this.speedValue.textContent = String(Math.round(speed));
    this.throttleFill.style.width = `${Math.round(throttle * 100)}%`;
    this.boostFill.style.width = `${Math.round(boost * 100)}%`;
  }

  computeLead(
    shooterPos: THREE.Vector3,
    forward: THREE.Vector3,
    muzzleSpeed: number,
    targets: readonly LeadTarget[],
    camera: THREE.Camera,
  ): LeadResult {
    const coneCos = Math.cos(THREE.MathUtils.degToRad(WEAPON.LEAD_CONE_DEG));
    let best: LeadTarget | null = null;
    let bestDistance = Infinity;

    for (const target of targets) {
      if (!target.alive) continue;
      _toTarget.subVectors(target.pos, shooterPos);
      const distance = _toTarget.length();
      if (distance > WEAPON.LEAD_RANGE || distance < 1) continue;
      _toTarget.divideScalar(distance);
      if (forward.dot(_toTarget) < coneCos) continue;

      let flightTime = distance / muzzleSpeed;
      for (let i = 0; i < 3; i++) {
        _predicted.copy(target.pos).addScaledVector(target.velocity, flightTime);
        flightTime = _predicted.distanceTo(shooterPos) / muzzleSpeed;
      }
      const interceptDistance = _predicted.distanceTo(shooterPos);
      if (interceptDistance < bestDistance) {
        bestDistance = interceptDistance;
        best = target;
        _intercept.copy(_predicted);
      }
    }

    if (!best) {
      return { target: null, intercept: null, screen: { x: 0, y: 0, visible: false }, magnet: 0 };
    }

    _project.copy(_intercept).project(camera);
    _leadDir.subVectors(_intercept, shooterPos).normalize();
    const angle = Math.acos(THREE.MathUtils.clamp(forward.dot(_leadDir), -1, 1));
    const magnetCos = Math.cos(THREE.MathUtils.degToRad(WEAPON.MAGNET_CONE_DEG));
    const magnet = forward.dot(_leadDir) >= magnetCos ? 1 - angle / (Math.PI * WEAPON.MAGNET_CONE_DEG / 180) : 0;

    return { target: best, intercept: _intercept, screen: { x: _project.x, y: _project.y, visible: _project.z < 1 }, magnet };
  }

  updateLead(lead: LeadResult): void {
    this.leadPip.style.display = lead.screen.visible ? 'block' : 'none';
    if (lead.screen.visible) {
      this.leadPip.style.transform =
        `translate(${(lead.screen.x * 0.5 + 0.5) * window.innerWidth}px, ${(0.5 - lead.screen.y * 0.5) * window.innerHeight}px) rotate(45deg)`;
    }
  }

  /** Clamps red chevrons to a ring for enemies outside the camera frustum. */
  updateThreats(sources: Iterable<ThreatSource>, camera: THREE.PerspectiveCamera): void {
    for (const el of this.threats) el.style.display = 'none';
    let slot = 0;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const radius = h * 0.35;
    _invQuat.copy(camera.quaternion).invert();

    for (const source of sources) {
      if (!source.alive || slot >= this.threats.length) continue;
      _toTarget.subVectors(source.pos, camera.position);
      const distance = _toTarget.length();
      if (distance < 1) continue;
      _project.copy(source.pos).project(camera);
      const offscreen = _project.z >= 1 || Math.abs(_project.x) > 1 || Math.abs(_project.y) > 1;
      if (!offscreen) continue;

      _viewDir.copy(_toTarget).divideScalar(distance).applyQuaternion(_invQuat);
      let dx = _viewDir.x;
      let dy = -_viewDir.y;
      if (dx * dx + dy * dy < 1e-6) dx = 1;
      const length = Math.hypot(dx, dy);
      dx /= length;
      dy /= length;
      const scale = THREE.MathUtils.clamp(1.5 - distance / 700, 0.7, 1.7);
      const el = this.threats[slot++];
      el.style.display = 'block';
      el.style.transform =
        `translate(${w / 2 + dx * radius}px, ${h / 2 + dy * radius}px) rotate(${Math.atan2(dx, -dy)}rad) scale(${scale})`;
    }
  }

  showHitmarker(): void {
    this.hitTimer = 0.14;
    this.hitmarker.style.opacity = '1';
  }

  tick(dt: number): void {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarker.style.opacity = '0';
    }
    for (let i = this.feedRows.length - 1; i >= 0; i--) {
      const row = this.feedRows[i];
      row.life -= dt;
      if (row.life <= 0) {
        row.el.remove();
        this.feedRows.splice(i, 1);
      } else if (row.life < 1) {
        row.el.style.opacity = String(row.life);
      }
    }
  }
}
