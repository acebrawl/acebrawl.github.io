import * as THREE from 'three';
import { PilotProfiles, levelProgress } from '../core/PilotProfiles';
import {
  MATCH,
  PILOT_COLORS,
  WEAPON,
  type CollisionSphere,
  type EntityState,
  type GameMode,
  type Team,
} from '@ace-brawl/shared';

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
  team?: Team;
  level?: number;
  isLocal?: boolean;
}

export interface LobbyRoom {
  code: string;
  hostName: string;
  players: number;
  mode: GameMode;
}

export interface MinimapLocal {
  x: number;
  z: number;
  /** Heading in radians: atan2(forward.x, -forward.z). */
  heading: number;
}

export interface EnemyLabelTarget {
  pos: THREE.Vector3;
  name: string;
  isBot: boolean;
}

export interface MinimapBlip {
  x: number;
  z: number;
  colorIndex: number;
  type: 'player' | 'drone';
  team?: Team;
  outOfBounds?: boolean;
}

const _toTarget = new THREE.Vector3();
const _predicted = new THREE.Vector3();
const _intercept = new THREE.Vector3();
const _project = new THREE.Vector3();
const _leadDir = new THREE.Vector3();
const _viewDir = new THREE.Vector3();
const _invQuat = new THREE.Quaternion();
const _labelProject = new THREE.Vector3();
const THREAT_COUNT = 12;
const LABEL_COUNT = 8;

/** Stylised pilot bust, reused by the menu profile card and the in-flight vitals. */
const PILOT_AVATAR = `
<svg viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="50" cy="50" r="49" fill="#0b2f52" stroke="#ffd24d" stroke-width="3" />
  <path d="M10 96 Q50 68 90 96 Z" fill="#c8362f" stroke="#06223d" stroke-width="4" />
  <ellipse cx="50" cy="52" rx="24" ry="27" fill="#ffd7a6" stroke="#06223d" stroke-width="3.5" />
  <path d="M23 47 Q24 16 50 16 Q76 16 77 47 L69 45 Q67 27 50 27 Q33 27 31 45 Z" fill="#9a6034" stroke="#06223d" stroke-width="3.5" />
  <rect x="27" y="37" width="21" height="14" rx="6" fill="#bfe9ff" stroke="#06223d" stroke-width="3.5" />
  <rect x="52" y="37" width="21" height="14" rx="6" fill="#bfe9ff" stroke="#06223d" stroke-width="3.5" />
  <path d="M48 44 H52" stroke="#06223d" stroke-width="3.5" stroke-linecap="round" />
  <path d="M27 68 Q50 81 73 68 L76 79 Q50 93 24 79 Z" fill="#ff5a5a" stroke="#06223d" stroke-width="3.5" />
  <path d="M42 61 Q50 67 58 61" fill="none" stroke="#06223d" stroke-width="2.5" stroke-linecap="round" />
</svg>`;

/** Small silhouette used in the illustrated menu backdrop. */
const ART_PLANE = `
<g fill="#0a2b4d" stroke="#0a2b4d" stroke-width="3" stroke-linejoin="round">
  <ellipse cx="0" cy="0" rx="30" ry="5" />
  <rect x="-7" y="-19" width="14" height="38" rx="3" />
  <rect x="-5" y="6" width="10" height="26" rx="3" />
  <path d="M-29 0 L-46 -12 L-41 0 L-46 12 Z" />
  <circle cx="32" cy="0" r="6" fill="none" stroke-width="3" />
</g>`;

const MENU_ART = `
<svg class="menu-art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <g opacity=".82">
    <g transform="translate(630 168) rotate(-10)">${ART_PLANE}</g>
    <g transform="translate(1040 214) rotate(8) scale(.72)">${ART_PLANE}</g>
    <g transform="translate(780 320) rotate(-4) scale(.52)">${ART_PLANE}</g>
  </g>
  <g fill="none" stroke="#ffffff" stroke-width="3" stroke-dasharray="12 16" opacity=".5">
    <path d="M670 168 Q540 154 414 200" />
    <path d="M1010 212 Q902 224 812 268" />
  </g>
</svg>`;

const LOGO_PLANE = `
<svg class="logo-plane" viewBox="0 0 120 90" aria-hidden="true">
  <g fill="#0a2b4d" stroke="#0a2b4d" stroke-width="4" stroke-linejoin="round">
    <path d="M8 46 L58 30 L106 36 L92 50 L58 56 Z" />
    <path d="M46 22 L74 20 L70 42 L42 42 Z" />
    <path d="M52 56 L78 58 L70 72 L46 68 Z" />
    <path d="M8 46 L0 34 L6 48 L0 60 Z" />
  </g>
  <path d="M110 34 Q126 44 110 54" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" />
</svg>`;

const STYLE = `
#hud {
  font-family: 'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif;
  color: #fff8e7;
  text-shadow: 0 2px 0 #06223d, 0 4px 12px rgba(0,0,0,.45);
  -webkit-font-smoothing: antialiased;
}
.heading-font { font-family: 'Lilita One', 'Trebuchet MS', sans-serif; }
.hud-panel {
  background: linear-gradient(155deg, rgba(9,43,74,.94), rgba(4,22,42,.96));
  border: 2px solid rgba(148,214,255,.32);
  border-radius: 18px;
  box-shadow: 0 6px 0 rgba(3,17,33,.45), 0 16px 30px rgba(0,0,0,.32), inset 0 2px 0 rgba(255,255,255,.1);
}
/* The virtual reticle replaces the OS cursor only while actually flying. */
body.playing, body.playing * { cursor: none !important; }
body.paused #aim-reticle, body.paused #nose-crosshair, body.paused #lead-pip, body.paused .threat { display: none !important; }

/* Hold-Tab match leaderboard. */
#match-leaderboard {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(470px, calc(100vw - 40px)); max-height: 70vh; overflow: hidden;
  padding: 20px 22px; display: none; pointer-events: none; z-index: 6;
}
#match-leaderboard h2 { margin: 0 0 2px; font-size: 30px; color: #ffe066; text-align: center; text-shadow: 0 3px 0 #0a2b4d; }
.lb-sub { text-align: center; font-size: 11px; font-weight: 800; letter-spacing: 3px; color: #bfe9ff; margin-bottom: 14px; }
.lb-head, .lb-row {
  display: grid; grid-template-columns: 26px 38px 1fr 44px 44px 58px; gap: 7px;
  align-items: center; padding: 6px 10px; font-size: 15px; font-weight: 700; letter-spacing: 1px;
}
.lb-head { font-size: 11px; letter-spacing: 2px; color: #bfe9ff; opacity: .85; border-bottom: 2px solid rgba(148,214,255,.25); }
.lb-row { background: rgba(255,255,255,.06); border-radius: 8px; margin-top: 4px; }
.lb-row.local { background: rgba(255,164,46,.3); }
.lb-row.blue { border-left: 4px solid #3f9bff; }
.lb-row.red { border-left: 4px solid #ff5a5a; }
.lb-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lb-num { text-align: right; font-variant-numeric: tabular-nums; }
.lb-foot { text-align: center; font-size: 11px; font-weight: 800; letter-spacing: 2px; opacity: .7; margin-top: 14px; color: #bfe9ff; }

/* --- In-flight HUD: compact, corner-anchored, centre kept clear --- */
#game-hud { position: absolute; inset: 0; display: none; }
/* Aim: four soft corner pips around a tiny gold dot — the primary reticle. */
#aim-reticle { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; opacity: .96; }
.reticle-petal {
  position: absolute; left: 50%; top: 50%; margin: -4.5px 0 0 -2.5px;
  width: 5px; height: 9px; background: #f6fbff;
  border: 1.75px solid #0a2b4d; border-radius: 3px;
  box-shadow: 0 1px 3px rgba(0,0,0,.5);
}
.reticle-petal.p1 { transform: translate(-6.5px, -6.5px) rotate(-35deg); }
.reticle-petal.p2 { transform: translate(6.5px, -6.5px) rotate(35deg); }
.reticle-petal.p3 { transform: translate(-6.5px, 6.5px) rotate(35deg); }
.reticle-petal.p4 { transform: translate(6.5px, 6.5px) rotate(-35deg); }
.reticle-center {
  position: absolute; left: 11px; top: 11px; width: 4px; height: 4px;
  background: #ffd24d; border: 1.5px solid #0a2b4d; border-radius: 50%;
}

/* Nose: the original circle, slimmed down and softened. */
#nose-crosshair {
  position: absolute; width: 18px; height: 18px; margin: -9px 0 0 -9px;
  border: 2.5px solid #ff9a2e; border-radius: 50%;
  box-shadow: 0 0 0 1.5px #0a2b4d, 0 2px 4px rgba(0,0,0,.5);
  opacity: 1;
}

/* Lead target: a hollow gold diamond with a bright centre. */
#lead-pip {
  position: absolute; width: 13px; height: 13px; margin: -7px 0 0 -7px;
  border: 2px solid #ffe066; transform: rotate(45deg);
  box-shadow: 0 0 0 1.5px #0a2b4d, 0 0 8px rgba(255,224,102,.7);
}
#lead-pip::after { content: ''; position: absolute; inset: 3px; background: #fff6da; border-radius: 1px; }
#hitmarker {
  position: absolute; left: 50%; top: 50%; margin: -11px 0 0 -11px;
  width: 22px; height: 22px; font-size: 22px; line-height: 22px; text-align: center;
  color: #fff6da; opacity: 0; transition: opacity 70ms linear;
  text-shadow: 0 2px 0 #0a2b4d, 0 4px 8px rgba(0,0,0,.5), 0 0 10px #ff9a2e;
}
#kill-banner {
  position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%) scale(.75);
  opacity: 0; pointer-events: none; text-align: center; white-space: nowrap; z-index: 7;
  transition: opacity 120ms linear, transform 180ms cubic-bezier(.2,1.5,.4,1);
}
#kill-banner.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.kill-banner-title {
  font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: clamp(30px, 4vw, 48px);
  line-height: 1; color: #ffe066;
  text-shadow: 0 3px 0 #0a2b4d, 0 6px 0 #0a2b4d, 0 10px 22px rgba(0,0,0,.6);
}
.kill-banner-sub {
  margin-top: 3px; font-size: 13px; font-weight: 900; letter-spacing: 4px; color: #fff6da;
  text-shadow: 0 2px 0 #0a2b4d, 0 4px 10px rgba(0,0,0,.6);
}
#level-toast {
  position: absolute; left: 50%; top: 58%; transform: translate(-50%, -50%) scale(.8);
  opacity: 0; pointer-events: none; text-align: center; white-space: nowrap; z-index: 7;
  transition: opacity 140ms linear, transform 200ms cubic-bezier(.2,1.5,.4,1);
}
#level-toast.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.level-toast-title {
  font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: clamp(24px, 3vw, 36px);
  color: #8fe36b; text-shadow: 0 3px 0 #0a2b4d, 0 6px 0 #0a2b4d, 0 10px 20px rgba(0,0,0,.6);
}
.level-toast-sub { margin-top: 2px; font-size: 12px; font-weight: 900; letter-spacing: 3px; color: #fff6da; text-shadow: 0 2px 0 #0a2b4d, 0 4px 8px rgba(0,0,0,.6); }
#damage-indicator {
  position: absolute; inset: 0; pointer-events: none; z-index: 5; opacity: 0;
  box-shadow: inset 0 0 130px 34px rgba(255,45,45,.6);
  transition: opacity 130ms linear;
}
.damage-arrow {
  position: absolute; left: 50%; top: 50%; width: 0; height: 0;
  margin: -14px 0 0 -12px;
  border-left: 12px solid transparent; border-right: 12px solid transparent;
  border-bottom: 20px solid #ff5a5a;
  filter: drop-shadow(0 0 0 #0a2b4d) drop-shadow(0 3px 6px rgba(0,0,0,.6));
}
#respawn-screen {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  display: none; pointer-events: none; text-align: center; z-index: 8; white-space: nowrap;
}
.respawn-title {
  font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: clamp(42px, 6vw, 72px);
  line-height: 1; color: #ff6a6a; text-shadow: 0 4px 0 #0a2b4d, 0 8px 0 #0a2b4d, 0 14px 26px rgba(0,0,0,.7);
}
.respawn-sub { margin-top: 10px; font-size: 16px; font-weight: 900; letter-spacing: 4px; color: #fff6da; text-shadow: 0 2px 0 #0a2b4d, 0 4px 12px rgba(0,0,0,.6); }
.respawn-count { margin-top: 6px; font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: 46px; color: #ffe066; text-shadow: 0 3px 0 #0a2b4d, 0 6px 14px rgba(0,0,0,.6); }
#spawn-shield { position: absolute; left: 50%; top: 21%; transform: translateX(-50%); display: none; text-align: center; pointer-events: none; z-index: 6; }
.spawn-shield-pill {
  display: inline-block; padding: 6px 15px; border-radius: 10px;
  background: linear-gradient(180deg, #9af0ff, #3dbcd8); border: 2px solid #0a2b4d;
  color: #06263d; font-size: 14px; font-weight: 900; letter-spacing: 2px; text-shadow: none;
  box-shadow: 0 4px 12px rgba(0,0,0,.45);
}
.spawn-shield-sub { margin-top: 3px; font-size: 10px; font-weight: 900; letter-spacing: 2px; color: #bfe9ff; text-shadow: 0 2px 0 #0a2b4d, 0 4px 8px rgba(0,0,0,.6); }
#bounds-warning { position: absolute; left: 50%; top: 16%; transform: translateX(-50%); display: none; text-align: center; pointer-events: none; z-index: 6; }
.bounds-pill {
  display: inline-block; padding: 6px 15px; border-radius: 10px;
  background: linear-gradient(180deg, #ffd85c, #ff9a2e); border: 2px solid #0a2b4d;
  color: #2a1403; font-size: 13px; font-weight: 900; letter-spacing: 2px; text-shadow: none;
  box-shadow: 0 4px 12px rgba(0,0,0,.45);
}
.bounds-arrow {
  position: absolute; left: 50%; top: 46%; width: 0; height: 0; margin: -14px 0 0 -12px;
  border-left: 12px solid transparent; border-right: 12px solid transparent;
  border-bottom: 20px solid #ffd24d;
  filter: drop-shadow(0 0 0 #0a2b4d) drop-shadow(0 3px 6px rgba(0,0,0,.6));
}
.threat {
  position: absolute; width: 0; height: 0; margin: -7px 0 0 -8px;
  border-left: 8px solid transparent; border-right: 8px solid transparent;
  border-bottom: 14px solid #ff5a5a;
  filter: drop-shadow(0 0 0 #0a2b4d) drop-shadow(0 2px 3px rgba(0,0,0,.5));
}
#enemy-labels { position: absolute; inset: 0; pointer-events: none; z-index: 4; }
.enemy-label {
  position: absolute; display: none; white-space: nowrap;
  font-size: 12px; font-weight: 900; letter-spacing: 1.5px; color: #fff6da;
  text-shadow: 0 2px 0 #0a2b4d, 0 4px 0 #0a2b4d, 0 6px 12px rgba(0,0,0,.6);
}
.enemy-label .bot-tag { color: #ff9a2e; margin-right: 5px; }

/* Frameless HUD: text and icons float over the world, readable via outlines. */
#vitals { position: absolute; left: 14px; top: 12px; display: flex; align-items: center; gap: 8px; }
.health-ring { position: relative; width: 58px; height: 58px; flex: none; }
.health-ring > svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.ring-track { fill: none; stroke: #062844; stroke-width: 7; }
.ring-fill { fill: none; stroke: #8fe36b; stroke-width: 7; stroke-linecap: round; transition: stroke-dashoffset 140ms linear, stroke 220ms; }
.portrait { position: absolute; inset: 6px; border-radius: 50%; overflow: hidden; border: 1.5px solid #0a2b4d; background: #0b2f52; }
.portrait svg { width: 100%; height: 100%; transform: none; }
.vitals-meta { display: flex; flex-direction: column; }
.hp-value { font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: 26px; line-height: .9; letter-spacing: 1px; text-shadow: 0 2px 0 #06223d, 0 4px 0 #06223d, 0 6px 14px rgba(0,0,0,.6); }
.hp-plus { color: #ff5a5a; font-size: 20px; margin-left: 2px; }
.hud-pilot-level {
  display: inline-block; margin-top: 2px; padding: 0 5px; border-radius: 5px;
  background: linear-gradient(180deg,#ffd85c,#ff9a2e); border: 1.5px solid #0a2b4d;
  color: #2a1403; font-size: 10px; font-weight: 900; letter-spacing: 1px;
  text-shadow: none; align-self: flex-start;
}
.hud-pilot-name { font-size: 11px; font-weight: 800; letter-spacing: 1.5px; color: #ffe08a; text-transform: uppercase; margin-top: 3px; max-width: 130px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 0 #06223d, 0 3px 8px rgba(0,0,0,.6); }
#vitals.critical .ring-fill { stroke: #ff5a5a; }
#vitals.critical .hp-value { color: #ff8a8a; }

#top-scorebar { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; }
.team-score { display: flex; align-items: center; gap: 6px; font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: 23px; line-height: 1; text-shadow: 0 2px 0 #06223d, 0 4px 0 #06223d, 0 6px 12px rgba(0,0,0,.55); }
.team-flag { position: relative; display: block; width: 24px; height: 21px; flex: none; }
.team-flag::before { content: ''; position: absolute; left: 2px; top: 0; width: 2px; height: 21px; background: #eaf7ff; border: 1px solid #0a2b4d; }
.team-flag::after {
  content: ''; position: absolute; left: 6px; top: 1px; width: 17px; height: 12px;
  background: #2f8ede; border: 1.5px solid #0a2b4d;
  clip-path: polygon(0 0, 100% 0, 78% 50%, 100% 100%, 0 100%);
}
.flag-red::after { background: #ff5a5a; }
.score-caption { font-size: 10px; font-weight: 900; letter-spacing: 1.5px; color: #bfe9ff; }
.team-score .team-flag.hidden { display: none; }
#timer { display: none; font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: 26px; letter-spacing: 2px; color: #ffe066; padding: 0 6px; text-shadow: 0 2px 0 #06223d, 0 4px 0 #06223d, 0 6px 12px rgba(0,0,0,.55); }

/* The always-on scoreboard is redundant now: hold Tab for the full leaderboard. */
#scoreboard, #hint { display: none; }
.kill-row.team-blue { border-right-color: #3f9bff; }
.kill-row.team-red { border-right-color: #ff5a5a; }
.kill-row.local { border-right-color: #ffd24d; }
.kill-row .you-tag {
  display: inline-block; margin-right: 5px; padding: 0 5px; border-radius: 4px;
  background: #ffd24d; color: #2a1403; font-size: 10px; font-weight: 900; letter-spacing: 1px;
  text-shadow: none;
}
.board-row span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#killfeed { position: absolute; top: 12px; right: 14px; width: 190px; text-align: right; }
.kill-row {
  padding: 2px 8px; margin-bottom: 2px; border-right: 3px solid #ff9a2e;
  font-size: 12px; font-weight: 800; letter-spacing: .5px;
  text-shadow: 0 2px 0 #06223d, 0 4px 8px rgba(0,0,0,.6);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  transition: opacity 400ms linear;
}
.kill-row .killer { color: #ffe066; }
.kill-row .victim { color: #ffb3b3; }
.kill-row .plane-glyph { color: #bfe9ff; margin: 0 4px; }

#minimap {
  position: absolute; left: 14px; bottom: 14px; width: 112px; height: 112px; padding: 3px;
  border: 2px solid rgba(148,214,255,.5); border-radius: 50%; box-shadow: 0 4px 12px rgba(0,0,0,.5);
}
#minimap canvas { width: 100%; height: 100%; display: block; border-radius: 50%; background: #125e8c; }
.map-label {
  position: absolute; bottom: -2px; left: 50%; transform: translateX(-50%);
  padding: 0 5px; border-radius: 5px; background: #06223d;
  font-size: 8px; font-weight: 800; letter-spacing: 2px; color: #ffe066;
}
#flight-panel { position: absolute; right: 14px; bottom: 14px; width: 176px; }
.gauge { display: none; }
.readouts { width: 100%; min-width: 0; }
.readout { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.readout-label { font-size: 10px; font-weight: 800; letter-spacing: 1.5px; color: #bfe9ff; text-shadow: 0 1px 0 #06223d, 0 3px 6px rgba(0,0,0,.6); }
.readout-value { font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: 23px; line-height: 1; text-shadow: 0 2px 0 #06223d, 0 4px 0 #06223d, 0 6px 12px rgba(0,0,0,.6); }
.readout-value small { font-family: 'Barlow Condensed', sans-serif; font-size: 10px; opacity: .75; letter-spacing: 1px; }
.meter { height: 5px; margin-top: 4px; background: rgba(2,18,34,.75); border: 1px solid rgba(148,214,255,.26); border-radius: 4px; overflow: hidden; }
.meter > i { display: block; height: 100%; width: 50%; border-radius: 4px; transition: width 80ms linear; }
#throttle-fill { background: linear-gradient(90deg, #ffd24d, #ff9a2e); }
#boost-fill { background: linear-gradient(90deg, #5fe0ff, #8affd1); }
.meter-label { margin-top: 1px; font-size: 8px; font-weight: 700; letter-spacing: 1.5px; opacity: .72; }

#room-badge { position: absolute; left: 14px; top: 82px; padding: 4px 8px; border-radius: 9px; font-size: 10px; font-weight: 700; letter-spacing: 1px; pointer-events: auto; }
#room-badge button {
  font: inherit; font-size: 9px; font-weight: 800; letter-spacing: .5px; margin-left: 6px;
  border: 1.5px solid #6b2f12; border-radius: 5px; background: linear-gradient(180deg,#ffd85c,#ff9a2e);
  color: #2a1403; cursor: pointer; padding: 2px 6px;
}

/* --- Menus --- */
#overlay {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  pointer-events: auto;
  background: linear-gradient(90deg, rgba(3,20,38,.22) 0%, rgba(3,20,38,.04) 38%, rgba(3,20,38,0) 62%);
}
#overlay.pause-mode { background: rgba(3,18,34,.58); backdrop-filter: blur(4px); }
.pause-card { width: 380px; max-width: calc(100vw - 40px); padding: 28px 30px; text-align: center; }
.pause-card h2 { margin: 0 0 4px; font-size: 44px; color: #ffe066; text-shadow: 0 4px 0 #0a2b4d, 0 8px 18px rgba(0,0,0,.4); }
.pause-sub { font-size: 12px; font-weight: 800; letter-spacing: 3px; color: #bfe9ff; margin-bottom: 20px; }
.pause-actions { display: flex; flex-direction: column; gap: 10px; }
.pause-actions .btn { width: 100%; text-align: center; }
.pause-danger { background: linear-gradient(180deg,#ff8080,#d63f3f); color: #240707; border-color: #6b1d1d; box-shadow: 0 5px 0 #7a2222; }
.pause-back { margin-top: 14px; font-size: 12px; font-weight: 800; letter-spacing: 2px; color: #bfe9ff; background: none; border: 0; cursor: pointer; }
.pause-back:hover { color: #ffe066; }
.menu-shell { --nav-left: 32px; --nav-width: clamp(190px, 20vw, 286px); position: absolute; inset: 0; overflow: hidden; }
.menu-art { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; opacity: .92; }
.menu-shade {
  position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(90deg, rgba(3,20,38,.32) 0%, rgba(3,20,38,.06) 32%, transparent 58%);
}
.menu-logo {
  position: absolute; top: 22px; left: 32px; transform: rotate(-4deg); line-height: .76;
  color: #fff6da;
  text-shadow: -3px -3px 0 #0a2b4d, 3px -3px 0 #0a2b4d, -3px 3px 0 #0a2b4d,
               3px 3px 0 #0a2b4d, 0 7px 0 #0a2b4d, 0 15px 26px rgba(0,0,0,.55);
}
.menu-logo .ace { display: block; font-size: clamp(50px, 6vw, 92px); letter-spacing: 4px; }
.menu-logo .brawl { display: block; font-size: clamp(62px, 7.4vw, 116px); letter-spacing: 2px; color: #ffe066; }
.logo-plane { position: absolute; right: -132px; top: -6px; width: 118px; height: 90px; transform: rotate(-14deg); filter: drop-shadow(0 6px 0 rgba(6,29,51,.5)); }

.menu-nav {
  position: absolute; left: var(--nav-left); top: clamp(196px, 27vh, 292px);
  display: flex; flex-direction: column; gap: 10px;
  width: var(--nav-width); z-index: 3;
}
.nav-btn {
  position: relative; font: inherit; font-size: clamp(17px, 1.8vw, 26px); font-weight: 800;
  letter-spacing: 2px; text-transform: uppercase; text-align: left;
  padding: 9px 12px 9px 48px; border-radius: 12px; border: 3px solid #0a2b4d;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  background: linear-gradient(180deg, rgba(12,52,88,.96), rgba(6,32,58,.97));
  color: #eaf7ff; cursor: pointer;
  box-shadow: 0 5px 0 rgba(3,17,33,.55), 0 10px 20px rgba(0,0,0,.28);
  transition: transform 100ms, filter 120ms;
}
.nav-btn:hover { transform: translateY(-2px); filter: brightness(1.14); }
.nav-btn:active { transform: translateY(2px); }
.nav-btn .nav-icon { position: absolute; left: 13px; top: 50%; transform: translateY(-50%); width: 24px; text-align: center; font-size: 19px; color: #7fe9ff; }
.nav-btn[data-panel="leaderboards"] { font-size: .84em; letter-spacing: 1.5px; }
.nav-btn.selected {
  background: linear-gradient(180deg, #ffd85c, #ff9a2e); color: #2a1403; border-color: #6b2f12;
  box-shadow: 0 6px 0 #7a350f, 0 12px 24px rgba(0,0,0,.36); text-shadow: 0 1px 0 rgba(255,255,255,.35);
}
.nav-btn.selected .nav-icon { color: #2a1403; }

.menu-content {
  position: absolute; left: calc(var(--nav-left) + var(--nav-width) + 48px); top: 54%;
  transform: translateY(-42%);
  width: min(420px, calc(100vw - var(--nav-left) - var(--nav-width) - 80px)); z-index: 3;
}
.panel { padding: 24px 26px; }
.panel h2 { margin: 0 0 4px; font-size: clamp(30px, 3vw, 42px); color: #ffe066; text-shadow: 0 4px 0 #0a2b4d, 0 8px 18px rgba(0,0,0,.4); }
.panel .sub { font-size: 13px; font-weight: 700; letter-spacing: 3px; opacity: .78; margin-bottom: 18px; }
.field-label { display: block; text-align: left; font-size: 12px; font-weight: 800; letter-spacing: 2px; color: #bfe9ff; margin: 0 0 6px 2px; }
.menu-input {
  font: inherit; font-size: 17px; font-weight: 700; letter-spacing: 1px; padding: 10px 13px; width: 100%;
  border: 2px solid #0a2b4d; border-radius: 10px; background: rgba(255,255,255,.1);
  color: #fff; outline: none; transition: border-color 120ms, background 120ms;
}
.menu-input:focus { border-color: #ffd24d; background: rgba(255,210,77,.14); }
.menu-input::placeholder { color: rgba(234,247,255,.45); }
.mode-switch { display: flex; flex-direction: column; gap: 7px; margin-bottom: 16px; }
.mode-btn {
  font: inherit; text-align: left; padding: 8px 12px; border-radius: 10px;
  border: 3px solid #0a2b4d; background: rgba(6,32,58,.7); color: #eaf7ff; cursor: pointer;
  transition: filter 120ms, transform 100ms;
}
.mode-btn:hover { filter: brightness(1.16); transform: translateX(2px); }
.mode-btn b { display: block; font-size: 17px; font-weight: 900; letter-spacing: 2px; }
.mode-btn small { display: block; font-size: 11px; font-weight: 700; letter-spacing: 1px; opacity: .7; margin-top: 1px; }
.mode-btn.selected { background: linear-gradient(180deg,#ffd85c,#ff9a2e); color: #2a1403; border-color: #6b2f12; box-shadow: 0 4px 0 #7a350f; }
.mode-btn.selected small { opacity: .85; }
.mode-tag { font-size: 11px; font-weight: 900; letter-spacing: 2px; color: #ffe066; }
.podium-banner { margin: 0 0 14px; font-size: 22px; font-weight: 900; letter-spacing: 2px; color: #bfe9ff; }
.menu-actions { display: flex; gap: 9px; margin-top: 12px; }
.btn {
  font: inherit; font-size: 15px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;
  white-space: nowrap;
  padding: 10px 14px; border: 3px solid #0a2b4d; border-radius: 10px; cursor: pointer;
  box-shadow: 0 5px 0 rgba(3,17,33,.6); transition: transform 100ms, filter 120ms;
}
.btn:hover { transform: translateY(-2px); filter: brightness(1.1); }
.btn:active { transform: translateY(2px); }
.btn-primary { flex: 1; background: linear-gradient(180deg,#ffd85c,#ff9a2e); color: #2a1403; border-color: #6b2f12; box-shadow: 0 5px 0 #7a350f; }
.btn-secondary { flex: 1; background: rgba(127,233,255,.18); color: #d7f6ff; border-color: #0a2b4d; }
.btn-join { background: linear-gradient(180deg,#7fe9ff,#3dbcd8); color: #06263d; border-color: #0a2b4d; }
.join-box { margin-top: 20px; padding-top: 18px; border-top: 2px solid rgba(148,214,255,.2); }
.join-row { display: flex; gap: 9px; }
.join-row .menu-input { flex: 1; min-width: 0; }
.join-error {
  margin-top: 9px; padding: 8px 10px; border-radius: 8px;
  background: rgba(180,40,40,.28); border: 2px solid #ff6a6a;
  color: #fff0f0; font-size: 12px; font-weight: 900; letter-spacing: 1px; line-height: 1.4;
  text-shadow: 0 1px 0 #0a2b4d;
}
.menu-foot { margin-top: 18px; font-size: 11px; font-weight: 700; letter-spacing: 1.4px; opacity: .6; line-height: 1.6; }
.swatches { display: flex; flex-wrap: wrap; gap: 11px; margin: 8px 0 16px; }
.swatch { width: 44px; height: 44px; border-radius: 12px; border: 3px solid #0a2b4d; box-shadow: 0 4px 0 rgba(3,17,33,.55); cursor: pointer; }
.swatch.active { outline: 3px solid #ffe066; outline-offset: 3px; }
.control-list { margin: 8px 0 16px; }
.control-row { display: flex; justify-content: space-between; gap: 16px; padding: 7px 11px; font-size: 15px; font-weight: 700; letter-spacing: 1px; background: rgba(255,255,255,.06); border-radius: 8px; margin-bottom: 5px; }
.control-row b { color: #ffe066; }
.board-row { display: flex; justify-content: space-between; gap: 24px; font-size: 17px; font-weight: 700; padding: 6px 12px; background: rgba(255,255,255,.07); border-radius: 8px; margin-bottom: 5px; }
.board-row.mvp { background: rgba(255,210,77,.28); color: #ffe066; }
.board-empty { font-size: 14px; letter-spacing: 2px; opacity: .7; padding: 18px 0; }
.account-stats { font-size: 13px; font-weight: 800; letter-spacing: 1px; color: #bfe9ff; margin-bottom: 12px; line-height: 1.6; }
.account-list { margin: 6px 0 12px; max-height: 190px; overflow-y: auto; }
.account-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; margin-bottom: 5px; background: rgba(255,255,255,.06); border-radius: 8px; }
.account-row.active { background: rgba(255,164,46,.3); border: 1px solid rgba(255,210,77,.6); }
.account-name { font-size: 16px; font-weight: 800; letter-spacing: 1px; }
.account-level { font-size: 11px; font-weight: 800; letter-spacing: 2px; color: #ffe066; }
.account-use { font: inherit; font-size: 11px; font-weight: 800; letter-spacing: 1px; padding: 5px 9px; border: 2px solid #0a2b4d; border-radius: 7px; background: rgba(127,233,255,.18); color: #d7f6ff; cursor: pointer; }
.account-use:hover { background: rgba(255,210,77,.28); }
.status-text { min-height: 16px; margin-top: 8px; font-size: 11px; font-weight: 800; letter-spacing: 1.5px; color: #ffd24d; }

.menu-profile { position: absolute; right: 28px; top: 24px; display: flex; align-items: center; gap: 12px; padding: 10px 18px 10px 10px; z-index: 3; pointer-events: auto; cursor: pointer; }
.profile-edit { display: block; margin-top: 3px; font-size: 10px; font-weight: 900; letter-spacing: 2px; color: #7fe9ff; }
.menu-profile:hover .profile-edit { color: #ffe066; }
.profile-avatar { width: 64px; height: 64px; border-radius: 16px; overflow: hidden; border: 3px solid #0a2b4d; background: #0b2f52; flex: none; }
.profile-avatar svg { width: 100%; height: 100%; }
.profile-info { min-width: 186px; }
.profile-tag { font-size: 10px; font-weight: 800; letter-spacing: 3px; color: #7fe9ff; }
.profile-name { font-size: 21px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.profile-level {
  display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px;
  border-radius: 50%; background: linear-gradient(180deg,#ffd85c,#ff9a2e);
  border: 3px solid #0a2b4d; color: #2a1403; font-size: 19px; line-height: 1;
  text-shadow: none; margin-right: 8px; vertical-align: middle;
}
.xp-bar { height: 11px; margin-top: 6px; background: rgba(2,18,34,.8); border: 2px solid #0a2b4d; border-radius: 8px; overflow: hidden; }
.xp-bar > i { display: block; height: 100%; width: 0; background: linear-gradient(90deg,#ffd24d,#ff9a2e); transition: width 220ms; }
.menu-tagline {
  position: absolute; right: 28px; bottom: 26px; padding: 7px 14px; transform: rotate(-3deg);
  font-family: 'Barlow Condensed', 'Arial Narrow', sans-serif;
  font-size: clamp(13px, 1.4vw, 19px); font-weight: 800; letter-spacing: 2px; text-transform: uppercase;
  color: #fff6da; text-shadow: 0 2px 0 #0a2b4d, 0 4px 12px rgba(0,0,0,.4);
  z-index: 2; border-radius: 10px; background: rgba(6,32,58,.5); border: 2px solid rgba(148,214,255,.22);
}
.menu-tagline em { color: #ffe066; font-style: normal; }

.lobby-window { padding: 0; overflow: hidden; width: 520px; max-width: calc(100vw - 40px); }
.window-bar { display: flex; align-items: center; justify-content: space-between; padding: 13px 18px; background: rgba(127,233,255,.12); border-bottom: 2px solid rgba(148,214,255,.26); }
.window-title { font-size: 15px; font-weight: 800; letter-spacing: 3px; color: #bfe9ff; }
.window-tools { display: flex; gap: 7px; }
.window-tools button {
  font: inherit; font-size: 11px; font-weight: 800; letter-spacing: 1px; padding: 5px 10px; cursor: pointer;
  border: 2px solid #0a2b4d; border-radius: 8px; background: rgba(255,255,255,.1); color: #eaf7ff;
}
.window-tools button:hover { background: rgba(255,210,77,.26); }
.lobby-list { padding: 14px 18px; max-height: 330px; overflow-y: auto; min-height: 120px; }
.lobby-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 10px 12px; margin-bottom: 7px; border-radius: 10px; background: rgba(255,255,255,.07); border: 1px solid rgba(148,214,255,.16); }
.lobby-row:hover { background: rgba(255,210,77,.16); border-color: rgba(255,210,77,.5); }
.lobby-code { font-size: 20px; font-weight: 800; letter-spacing: 3px; color: #ffe066; }
.lobby-meta { font-size: 11px; font-weight: 700; letter-spacing: 1.5px; opacity: .68; margin-top: 2px; }
.lobby-join { font: inherit; font-size: 13px; font-weight: 800; letter-spacing: 1px; padding: 7px 13px; border: 3px solid #6b2f12; border-radius: 9px; background: linear-gradient(180deg,#ffd85c,#ff9a2e); color: #2a1403; cursor: pointer; }
.lobby-empty { padding: 34px 0; text-align: center; font-size: 13px; font-weight: 700; letter-spacing: 2px; opacity: .7; }
.window-foot { padding: 10px 18px 14px; font-size: 10px; font-weight: 700; letter-spacing: 1.5px; opacity: .55; text-align: center; }

.menu-card { text-align: center; padding: 34px 40px; width: 500px; max-width: calc(100vw - 40px); }
#podium h2 { margin: 0 0 18px; font-size: 34px; letter-spacing: 3px; color: #ffe066; }
.podium-row { display: flex; justify-content: space-between; gap: 40px; font-size: 17px; font-weight: 700; padding: 6px 12px; background: rgba(255,255,255,.08); border-radius: 8px; margin-bottom: 4px; }
.podium-row.mvp { background: rgba(255,210,77,.3); color: #ffe066; }
#podium-count { margin-top: 18px; font-size: 14px; font-weight: 800; letter-spacing: 3px; opacity: .85; }
.podium-progress {
  margin-top: 18px; padding: 12px 14px; border-radius: 10px;
  background: rgba(255,255,255,.06); border: 1px solid rgba(148,214,255,.22);
}
.podium-progress-label { font-size: 14px; font-weight: 900; letter-spacing: 1.5px; color: #ffe066; }
.podium-progress-sub { margin: 4px 0 7px; font-size: 11px; font-weight: 800; letter-spacing: 2px; color: #bfe9ff; }
.podium-levelup { margin-top: 9px; font-family: 'Lilita One', 'Trebuchet MS', sans-serif; font-size: 18px; color: #8fe36b; text-shadow: 0 2px 0 #0a2b4d, 0 4px 10px rgba(0,0,0,.6); }

@media (max-width: 980px) {
  .menu-profile { right: 16px; top: 16px; }
  .menu-tagline { right: 16px; bottom: 14px; }
  .logo-plane { width: 80px; right: -96px; }
}
@media (max-width: 700px) {
  .menu-logo { top: 14px; left: 18px; }
  .menu-logo .ace { font-size: 46px; }
  .menu-logo .brawl { font-size: 56px; }
  .logo-plane { display: none; }
  .menu-nav {
    left: 14px; right: 14px; top: 118px; width: auto;
    flex-direction: row; flex-wrap: wrap; gap: 5px;
  }
  .nav-btn { flex: 1 1 28%; min-width: 0; font-size: 14px; padding: 6px 8px; letter-spacing: 1px; text-align: center; }
  .nav-btn .nav-icon { display: none; }
  .menu-profile { padding: 7px 10px 7px 7px; gap: 8px; }
  .profile-avatar { width: 46px; height: 46px; }
  .profile-info { min-width: 108px; }
  .profile-name { font-size: 16px; }
  .menu-content {
    left: 14px; right: 14px; top: auto; bottom: 12px; width: auto;
    max-height: 52vh; overflow-y: auto; transform: none;
  }
  .menu-tagline { right: 14px; top: 184px; bottom: auto; transform: none; }
  .panel { padding: 16px 18px; }
  #vitals { left: 10px; top: 10px; }
  #top-scorebar { top: 8px; gap: 7px; padding: 4px 9px; }
  .team-score { font-size: 20px; }
  #timer { font-size: 23px; }
  #killfeed { top: 10px; right: 10px; width: 165px; }
  #room-badge { left: 10px; top: 76px; }
  #minimap { left: 10px; bottom: 10px; width: 100px; height: 100px; }
  #flight-panel { right: 10px; bottom: 10px; width: 170px; }
}
`;

function hexColor(index: number): string {
  return `#${PILOT_COLORS[index % PILOT_COLORS.length].toString(16).padStart(6, '0')}`;
}

/** Keeps internal spaces (e.g. "Ace Pilot") while trimming stray edges. */
function normaliseCallsign(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 16);
}

/** Owns every DOM overlay: reticles, meters, match UI, threats and menus. */
export class HUDManager {
  private readonly gameHud: HTMLElement;
  private readonly aim: HTMLElement;
  private readonly nose: HTMLElement;
  private readonly leadPip: HTMLElement;
  private readonly hitmarker: HTMLElement;
  private readonly killBanner: HTMLElement;
  private readonly levelToast: HTMLElement;
  private readonly damageIndicator: HTMLElement;
  private readonly damageArrow: HTMLElement;
  private readonly respawnScreen: HTMLElement;
  private readonly respawnTitle: HTMLElement;
  private readonly respawnCount: HTMLElement;
  private readonly spawnShield: HTMLElement;
  private readonly boundsWarning: HTMLElement;
  private readonly boundsArrow: HTMLElement;
  private readonly boundsText: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly throttleFill: HTMLElement;
  private readonly boostFill: HTMLElement;
  private readonly timer: HTMLElement;
  private readonly blueScore: HTMLElement;
  private readonly redScore: HTMLElement;
  private readonly leftFlag: HTMLElement;
  private readonly rightFlag: HTMLElement;
  private readonly leftCaption: HTMLElement;
  private readonly rightCaption: HTMLElement;
  private readonly hpNumber: HTMLElement;
  private readonly healthFill: SVGCircleElement;
  private readonly vitals: HTMLElement;
  private readonly hudName: HTMLElement;
  private readonly hudLevelEl: HTMLElement;
  private readonly roomBadge: HTMLElement;
  private readonly scoreboard: HTMLElement;
  private readonly killfeed: HTMLElement;
  private readonly leaderboard: HTMLElement;
  private readonly overlay: HTMLElement;

  private readonly mapCanvas: HTMLCanvasElement;
  private readonly mapCtx: CanvasRenderingContext2D | null;
  private mapColliders: readonly CollisionSphere[] = [];

  private pauseCard: HTMLElement | null = null;
  private pauseResumeHandler: () => void = () => {};
  private pauseQuitHandler: () => void = () => {};
  private escapeHandler: () => void = () => {};
  private menuShell: HTMLElement | null = null;
  private menuCard: HTMLElement | null = null;
  private lobbyWindow: HTMLElement | null = null;
  private lobbyList: HTMLElement | null = null;
  private browseButton: HTMLButtonElement | null = null;
  private nameInput: HTMLInputElement | null = null;
  private codeInput: HTMLInputElement | null = null;
  private profileNameEl: HTMLElement | null = null;
  private profileLevelEl: HTMLElement | null = null;
  private xpFillEl: HTMLElement | null = null;
  private levelBadges: HTMLElement[] = [];
  private currentRooms: LobbyRoom[] = [];
  private lastStandings: StandingEntry[] = [];
  private allStandings: StandingEntry[] = [];
  private leaderboardVisible = false;
  private matchBotKills = 0;
  private readonly profiles: PilotProfiles;
  private levelToastTimer = 0;
  private damageTimer = 0;
  private respawnTimer = 0;
  private gameMode: GameMode = 'ffa';
  private selectedMode: GameMode = 'ffa';
  private localTeam: Team | undefined;
  private onCreateHandler: (name: string, mode: GameMode) => void = () => {};
  private onJoinHandler: (name: string, code: string) => Promise<boolean> | boolean = () => true;
  private onBrowseHandler: () => void = () => {};
  private previewColorHandler: ((color: number) => void) | null = null;
  private pendingCode = '';
  private activeColor = 1;
  private nameGetter: () => string = () => 'Pilot';
  private joinHandler: (name: string, code: string) => void = () => {};
  private hitTimer = 0;
  private killBannerTimer = 0;
  private readonly threats: HTMLElement[] = [];
  private readonly enemyLabels: HTMLElement[] = [];
  private readonly feedRows: { el: HTMLElement; life: number }[] = [];

  constructor(container: HTMLElement, profiles: PilotProfiles = new PilotProfiles()) {
    this.profiles = profiles;
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    this.gameHud = this.make(container, 'div', 'game-hud');

    const aim = this.make(this.gameHud, 'div', 'aim-reticle');
    aim.innerHTML = '<i class="reticle-petal p1"></i><i class="reticle-petal p2"></i><i class="reticle-petal p3"></i><i class="reticle-petal p4"></i><i class="reticle-center"></i>';
    this.aim = aim;
    this.nose = this.make(this.gameHud, 'div', 'nose-crosshair');
    this.nose.style.display = 'none';
    this.leadPip = this.make(this.gameHud, 'div', 'lead-pip');
    this.leadPip.style.display = 'none';
    this.hitmarker = this.make(this.gameHud, 'div', 'hitmarker');
    this.hitmarker.textContent = '✕';
    this.killBanner = this.make(this.gameHud, 'div', 'kill-banner');
    this.killBanner.innerHTML = '<div class="kill-banner-title"></div><div class="kill-banner-sub"></div>';
    this.levelToast = this.make(this.gameHud, 'div', 'level-toast');
    this.levelToast.innerHTML = '<div class="level-toast-title"></div><div class="level-toast-sub"></div>';
    this.damageIndicator = this.make(this.gameHud, 'div', 'damage-indicator');
    this.damageArrow = this.make(this.damageIndicator, 'div', 'damage-arrow');
    this.damageArrow.className = 'damage-arrow';
    this.respawnScreen = this.make(this.gameHud, 'div', 'respawn-screen');
    this.respawnScreen.innerHTML =
      '<div class="respawn-title"></div><div class="respawn-sub">RESPAWNING</div><div class="respawn-count"></div>';
    this.respawnTitle = this.respawnScreen.querySelector<HTMLElement>('.respawn-title')!;
    this.respawnCount = this.respawnScreen.querySelector<HTMLElement>('.respawn-count')!;
    this.spawnShield = this.make(this.gameHud, 'div', 'spawn-shield');
    this.spawnShield.innerHTML =
      '<div class="spawn-shield-pill">SPAWN SHIELD ACTIVE</div><div class="spawn-shield-sub">DAMAGE IMMUNITY</div>';
    this.boundsWarning = this.make(this.gameHud, 'div', 'bounds-warning');
    this.boundsWarning.innerHTML = '<div class="bounds-pill"></div><div class="bounds-arrow"></div>';
    this.boundsText = this.boundsWarning.querySelector<HTMLElement>('.bounds-pill')!;
    this.boundsArrow = this.boundsWarning.querySelector<HTMLElement>('.bounds-arrow')!;

    const threatLayer = this.make(this.gameHud, 'div', 'threats');
    for (let i = 0; i < THREAT_COUNT; i++) {
      const el = this.make(threatLayer, 'div', `threat-${i}`);
      el.className = 'threat';
      el.style.display = 'none';
      this.threats.push(el);
    }

    const labelLayer = this.make(this.gameHud, 'div', 'enemy-labels');
    for (let i = 0; i < LABEL_COUNT; i++) {
      const el = this.make(labelLayer, 'div', `enemy-label-${i}`);
      el.className = 'enemy-label';
      this.enemyLabels.push(el);
    }

    // Pilot portrait + circular health ring.
    this.vitals = this.make(this.gameHud, 'div', 'vitals');
    this.vitals.className = 'vitals';
    const ring = document.createElement('div');
    ring.className = 'health-ring';
    ring.innerHTML = `
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle class="ring-track" cx="50" cy="50" r="42"></circle>
        <circle class="ring-fill" cx="50" cy="50" r="42"></circle>
      </svg>
      <div class="portrait">${PILOT_AVATAR}</div>`;
    this.healthFill = ring.querySelector<SVGCircleElement>('.ring-fill')!;
    const healthCircumference = 2 * Math.PI * 42;
    this.healthFill.style.strokeDasharray = String(healthCircumference);
    this.healthFill.style.strokeDashoffset = '0';
    const vitalsMeta = document.createElement('div');
    vitalsMeta.className = 'vitals-meta';
    const hpValue = document.createElement('div');
    hpValue.className = 'hp-value';
    this.hpNumber = this.make(hpValue, 'span', 'hp-number');
    const plus = document.createElement('span');
    plus.className = 'hp-plus';
    plus.textContent = '+';
    hpValue.appendChild(plus);
    this.hudLevelEl = this.make(vitalsMeta, 'div', 'hud-pilot-level');
    this.hudName = this.make(vitalsMeta, 'div', 'hud-pilot-name');
    vitalsMeta.prepend(hpValue);
    this.vitals.append(ring, vitalsMeta);

    // Team score strip + timer.
    const scorebar = this.make(this.gameHud, 'div', 'top-scorebar');
    scorebar.className = 'scorebar';
    const blue = document.createElement('div');
    blue.className = 'team-score';
    this.leftFlag = document.createElement('span');
    this.leftFlag.className = 'team-flag flag-blue';
    this.leftCaption = this.make(blue, 'span', 'left-caption');
    this.leftCaption.className = 'score-caption';
    this.blueScore = this.make(blue, 'span', 'score-blue');
    this.timer = this.make(this.gameHud, 'div', 'timer');
    const red = document.createElement('div');
    red.className = 'team-score';
    this.redScore = this.make(red, 'span', 'score-red');
    this.rightCaption = this.make(red, 'span', 'right-caption');
    this.rightCaption.className = 'score-caption';
    this.rightFlag = document.createElement('span');
    this.rightFlag.className = 'team-flag flag-red';
    blue.prepend(this.leftFlag);
    red.appendChild(this.rightFlag);
    scorebar.append(blue, this.timer, red);

    this.scoreboard = this.make(this.gameHud, 'div', 'scoreboard');
    this.killfeed = this.make(this.gameHud, 'div', 'killfeed');
    this.leaderboard = this.make(this.gameHud, 'div', 'match-leaderboard');
    this.leaderboard.className = 'hud-panel';

    // Circular radar.
    const minimap = this.make(this.gameHud, 'div', 'minimap');
    minimap.className = 'minimap';
    this.mapCanvas = document.createElement('canvas');
    this.mapCanvas.width = 320;
    this.mapCanvas.height = 320;
    minimap.appendChild(this.mapCanvas);
    const mapLabel = document.createElement('div');
    mapLabel.className = 'map-label';
    mapLabel.textContent = 'RADAR';
    minimap.appendChild(mapLabel);
    this.mapCtx = this.mapCanvas.getContext('2d');
    this.mapCtx?.scale(2, 2);

    // Flight readouts: speed, throttle, afterburner.
    const panel = this.make(this.gameHud, 'div', 'flight-panel');
    panel.className = 'flight-panel';
    const gauge = document.createElement('div');
    gauge.innerHTML = `
      <svg class="gauge" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M10 52 A22 22 0 0 1 54 52" fill="none" stroke="#062844" stroke-width="8" stroke-linecap="round"></path>
        <path d="M10 52 A22 22 0 0 1 54 52" fill="none" stroke="#ffd24d" stroke-width="8" stroke-linecap="round" stroke-dasharray="70" stroke-dashoffset="22"></path>
        <path d="M32 52 L44 33" stroke="#fff8e7" stroke-width="3" stroke-linecap="round"></path>
        <circle cx="32" cy="52" r="4" fill="#fff8e7"></circle>
      </svg>`;
    panel.appendChild(gauge.firstElementChild as Element);
    const readouts = document.createElement('div');
    readouts.className = 'readouts';
    const speed = document.createElement('div');
    speed.className = 'readout';
    const speedLabel = document.createElement('span');
    speedLabel.className = 'readout-label';
    speedLabel.textContent = 'SPEED';
    const speedValue = document.createElement('span');
    speedValue.className = 'readout-value';
    this.speedValue = this.make(speedValue, 'span', 'speed-value');
    const speedUnit = document.createElement('small');
    speedUnit.textContent = ' M/S';
    speedValue.appendChild(speedUnit);
    speed.append(speedLabel, speedValue);
    readouts.appendChild(speed);
    const throttle = this.make(readouts, 'div', 'throttle-meter');
    throttle.className = 'meter';
    this.throttleFill = this.make(throttle, 'i', 'throttle-fill');
    const throttleLabel = this.make(readouts, 'div', 'throttle-label');
    throttleLabel.className = 'meter-label';
    throttleLabel.textContent = 'THROTTLE';
    const boost = this.make(readouts, 'div', 'boost-meter');
    boost.className = 'meter';
    this.boostFill = this.make(boost, 'i', 'boost-fill');
    const boostLabel = this.make(readouts, 'div', 'boost-label');
    boostLabel.className = 'meter-label';
    boostLabel.textContent = 'AFTERBURNER';
    panel.appendChild(readouts);

    this.make(this.gameHud, 'div', 'hint').textContent =
      'MOUSE  AIM   ·   W / S  THROTTLE   ·   A / D  ROLL   ·   SPACE  BOOST   ·   LEFT CLICK  FIRE';

    this.roomBadge = this.make(this.gameHud, 'div', 'room-badge');
    this.roomBadge.className = 'room-badge';
    this.roomBadge.style.display = 'none';

    this.overlay = this.make(container, 'div', 'overlay');
    this.updateProfileUI();

    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (this.lobbyWindow?.style.display === 'block') {
        this.closeLobby();
      } else if (this.pauseCard) {
        this.resumeFromPause();
      } else {
        this.escapeHandler();
      }
    });
  }

  /** Main wiring: Escape outside of menus toggles the in-match pause overlay. */
  setEscapeHandler(handler: () => void): void {
    this.escapeHandler = handler;
  }

  isPauseOpen(): boolean {
    return this.pauseCard !== null;
  }

  showPauseMenu(onResume: () => void, onQuit: () => void): void {
    this.hideLeaderboard();
    this.hideKillBanner();
    this.levelToast.classList.remove('show');
    this.levelToastTimer = 0;
    this.hideRespawn();
    this.setInvulnerability(false);
    this.hideBoundsWarning();
    this.damageIndicator.style.opacity = '0';
    this.damageTimer = 0;
    this.pauseResumeHandler = onResume;
    this.pauseQuitHandler = onQuit;
    this.overlay.innerHTML = '';
    this.overlay.style.display = 'flex';
    this.overlay.classList.add('pause-mode');
    document.body.classList.add('paused');
    document.body.classList.remove('playing');
    this.renderPausePanel('main');
  }

  private renderPausePanel(mode: 'main' | 'settings'): void {
    this.overlay.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'pause-card hud-panel';
    if (mode === 'main') {
      card.innerHTML = `
        <h2 class="heading-font">MATCH MENU</h2>
        <div class="pause-sub">THE DOGFIGHT CONTINUES</div>
      `;
      const actions = document.createElement('div');
      actions.className = 'pause-actions';
      const resume = document.createElement('button');
      resume.className = 'btn btn-primary';
      resume.textContent = 'BACK TO ACTION';
      resume.addEventListener('click', () => this.resumeFromPause());
      const settings = document.createElement('button');
      settings.className = 'btn btn-secondary';
      settings.textContent = 'SETTINGS';
      settings.addEventListener('click', () => this.renderPausePanel('settings'));
      const quit = document.createElement('button');
      quit.className = 'btn pause-danger';
      quit.textContent = 'QUIT MATCH';
      quit.addEventListener('click', () => {
        this.hidePauseMenu();
        this.pauseQuitHandler();
      });
      actions.append(resume, settings, quit);
      card.appendChild(actions);
    } else {
      card.innerHTML = `
        <h2 class="heading-font">SETTINGS</h2>
        <div class="pause-sub">FLIGHT SCHOOL · CONTROLS</div>
      `;
      const controls: [string, string][] = [
        ['AIM', 'MOUSE'],
        ['THROTTLE', 'W / S'],
        ['ROLL', 'A / D'],
        ['AFTERBURNER', 'SPACE'],
        ['FIRE CANNONS', 'LEFT CLICK'],
        ['ZOOM IN', 'RIGHT MOUSE'],
      ];
      const list = document.createElement('div');
      list.className = 'control-list';
      for (const [label, key] of controls) {
        const row = document.createElement('div');
        row.className = 'control-row';
        const name = document.createElement('span');
        name.textContent = label;
        const value = document.createElement('b');
        value.textContent = key;
        row.append(name, value);
        list.appendChild(row);
      }
      const back = document.createElement('button');
      back.className = 'pause-back';
      back.textContent = '← BACK';
      back.addEventListener('click', () => this.renderPausePanel('main'));
      card.append(list, back);
    }
    this.overlay.appendChild(card);
    this.pauseCard = card;
  }

  private resumeFromPause(): void {
    this.hidePauseMenu();
    this.pauseResumeHandler();
  }

  hidePauseMenu(): void {
    this.pauseCard = null;
    this.overlay.classList.remove('pause-mode');
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = '';
    document.body.classList.remove('paused');
    document.body.classList.add('playing');
  }

  private make(parent: HTMLElement, tag: string, id: string): HTMLElement {
    const el = document.createElement(tag);
    el.id = id;
    parent.appendChild(el);
    return el;
  }

  /** Feed real island collision discs into the radar so it draws the actual arena. */
  setMinimapWorld(colliders: readonly CollisionSphere[]): void {
    this.mapColliders = colliders;
  }

  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
    this.selectedMode = mode;
  }

  /** Held-Tab scoreboard: all pilots, ranked, with live K/D ratios. */
  showLeaderboard(): void {
    this.leaderboardVisible = true;
    this.leaderboard.style.display = 'block';
    this.renderLeaderboard();
  }

  hideLeaderboard(): void {
    this.leaderboardVisible = false;
    this.leaderboard.style.display = 'none';
  }

  private renderLeaderboard(): void {
    const panel = this.leaderboard;
    panel.innerHTML = `
      <h2 class="heading-font">MATCH LEADERBOARD</h2>
      <div class="lb-sub">${this.gameMode === 'tdm' ? 'TEAM DEATHMATCH' : 'FREE FOR ALL'}</div>
    `;
    const head = document.createElement('div');
    head.className = 'lb-head';
    for (const label of ['#', 'LVL', 'PILOT', 'K', 'D', 'K/D']) {
      const cell = document.createElement('span');
      cell.textContent = label;
      if (label !== '#' && label !== 'PILOT') cell.className = 'lb-num';
      head.appendChild(cell);
    }
    panel.appendChild(head);

    this.allStandings.forEach((entry, index) => {
      const row = document.createElement('div');
      row.className = `lb-row${entry.isLocal ? ' local' : ''}${entry.team ? ` ${entry.team}` : ''}`;
      const rank = document.createElement('span');
      rank.textContent = String(index + 1);
      const level = document.createElement('span');
      level.className = 'lb-num';
      level.textContent = String(entry.level ?? 1);
      const name = document.createElement('span');
      name.className = 'lb-name';
      name.textContent = entry.name;
      const kills = document.createElement('span');
      kills.className = 'lb-num';
      kills.textContent = String(entry.kills);
      const deaths = document.createElement('span');
      deaths.className = 'lb-num';
      deaths.textContent = String(entry.deaths);
      const ratio = document.createElement('span');
      ratio.className = 'lb-num';
      ratio.textContent = (entry.kills / Math.max(1, entry.deaths)).toFixed(2);
      row.append(rank, level, name, kills, deaths, ratio);
      panel.appendChild(row);
    });

    const foot = document.createElement('div');
    foot.className = 'lb-foot';
    foot.textContent = 'HOLD TAB TO KEEP THIS OPEN';
    panel.appendChild(foot);
  }

  updateVitals(hp: number, alive: boolean): void {
    const fraction = THREE.MathUtils.clamp(hp / MATCH.MAX_HP, 0, 1);
    const circumference = 2 * Math.PI * 42;
    this.healthFill.style.strokeDashoffset = String(circumference * (1 - fraction));
    this.healthFill.style.stroke = fraction > 0.5 ? '#8fe36b' : fraction > 0.25 ? '#ffd24d' : '#ff5a5a';
    this.hpNumber.textContent = String(Math.max(0, Math.round(hp)));
    this.vitals.classList.toggle('critical', !alive || fraction < 0.25);
  }

  updateMinimap(local: MinimapLocal, blips: readonly MinimapBlip[], count: number, outOfBounds = false): void {
    const ctx = this.mapCtx;
    if (!ctx) return;
    const S = 160;
    const center = S / 2;
    const scale = 0.052;
    const cos = Math.cos(local.heading);
    const sin = Math.sin(local.heading);
    const projectX = (wx: number, wz: number): number => center + ((wx - local.x) * cos + (wz - local.z) * sin) * scale;
    const projectY = (wx: number, wz: number): number => center + (-(wx - local.x) * sin + (wz - local.z) * cos) * scale;

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, center - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = outOfBounds ? '#7a2f3a' : '#125e8c';
    ctx.fillRect(0, 0, S, S);
    if (outOfBounds) {
      ctx.strokeStyle = '#ff6a6a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(center, center, center - 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Other aircraft and bots: blue for squadron mates, red for all enemies.
    for (let i = 0; i < count; i++) {
      const blip = blips[i];
      const x = projectX(blip.x, blip.z);
      const y = projectY(blip.x, blip.z);
      if (x < 4 || x > S - 4 || y < 4 || y > S - 4) continue;
      const friendly = blip.type === 'player' && this.gameMode === 'tdm' &&
        this.localTeam && blip.team === this.localTeam;
      ctx.beginPath();
      ctx.arc(x, y, blip.type === 'drone' ? 3.5 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = friendly ? '#3f9bff' : '#ff5a5a';
      ctx.fill();
      ctx.strokeStyle = blip.outOfBounds ? '#ffd24d' : '#06223d';
      ctx.lineWidth = blip.outOfBounds ? 3 : 1.5;
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(center, center);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = outOfBounds ? '#ff6a6a' : '#ffe066';
    ctx.fill();
    ctx.strokeStyle = '#06223d';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  showTitle(
    onCreate: (name: string, mode: GameMode) => void,
    onJoin: (name: string, code: string) => Promise<boolean> | boolean,
    onBrowse: () => void,
    initialCode = '',
    onPreviewColor?: (color: number) => void,
  ): void {
    this.gameHud.style.display = 'none';
    this.overlay.innerHTML = '';
    this.overlay.style.display = 'flex';
    this.pauseCard = null;
    this.overlay.classList.remove('pause-mode');
    document.body.classList.remove('paused', 'playing');
    this.profiles.discardMatch();
    this.updateProfileUI();
    this.hideLeaderboard();
    this.hideKillBanner();
    this.levelToast.classList.remove('show');
    this.levelToastTimer = 0;
    this.hideRespawn();
    this.setInvulnerability(false);
    this.hideBoundsWarning();
    this.damageIndicator.style.opacity = '0';
    this.damageTimer = 0;
    this.selectedMode = this.gameMode;

    this.onCreateHandler = onCreate;
    this.onJoinHandler = onJoin;
    this.onBrowseHandler = onBrowse;
    this.previewColorHandler = onPreviewColor ?? null;
    this.pendingCode = initialCode;

    const shell = document.createElement('div');
    shell.className = 'menu-shell';
    shell.innerHTML = `
      ${MENU_ART}
      <div class="menu-shade"></div>
      <div class="menu-logo heading-font">
        <span class="ace">ACE</span>
        <span class="brawl">BRAWL</span>
        ${LOGO_PLANE}
      </div>
      <div class="menu-profile hud-panel">
        <div class="profile-avatar">${PILOT_AVATAR}</div>
        <div class="profile-info">
          <div class="profile-tag">PILOT PROFILE</div>
          <div class="profile-name"></div>
          <div>
            <span class="profile-level heading-font"></span>
            <span class="profile-tag">LEVEL</span>
          </div>
          <div class="xp-bar"><i></i></div>
          <span class="profile-edit">EDIT ACCOUNT ›</span>
        </div>
      </div>
      <nav class="menu-nav">
        <button class="nav-btn selected" data-panel="play"><span class="nav-icon">▶</span>PLAY</button>
        <button class="nav-btn" data-panel="garage"><span class="nav-icon">⚒</span>GARAGE</button>
        <button class="nav-btn" data-panel="settings"><span class="nav-icon">⚙</span>SETTINGS</button>
        <button class="nav-btn" data-panel="leaderboards"><span class="nav-icon">★</span>LEADERBOARDS</button>
        <button class="nav-btn" data-panel="quit"><span class="nav-icon">⏻</span>QUIT</button>
      </nav>
      <div class="menu-content" id="menu-content"></div>
      <div class="menu-tagline">FLY SAFE, <em>SHOOT STRAIGHT.</em></div>
    `;
    this.overlay.appendChild(shell);
    this.menuShell = shell;

    this.profileNameEl = shell.querySelector<HTMLElement>('.profile-name');
    this.profileLevelEl = shell.querySelector<HTMLElement>('.profile-level');
    this.xpFillEl = shell.querySelector<HTMLElement>('.xp-bar > i');
    const content = shell.querySelector<HTMLElement>('#menu-content')!;
    this.menuCard = content;

    const navButtons = shell.querySelectorAll<HTMLButtonElement>('.nav-btn');
    const select = (panel: string): void => {
      for (const button of navButtons) button.classList.toggle('selected', button.dataset.panel === panel);
      this.renderPanel(panel, content);
    };
    for (const button of navButtons) {
      button.addEventListener('click', () => select(button.dataset.panel ?? 'play'));
    }
    shell.querySelector('.menu-profile')?.addEventListener('click', () => select('account'));

    this.lobbyWindow = document.createElement('div');
    this.lobbyWindow.className = 'lobby-window hud-panel';
    this.lobbyWindow.style.display = 'none';
    const bar = document.createElement('div');
    bar.className = 'window-bar';
    const barTitle = document.createElement('div');
    barTitle.className = 'window-title';
    barTitle.textContent = 'OPEN ROOMS';
    const tools = document.createElement('div');
    tools.className = 'window-tools';
    const refresh = document.createElement('button');
    refresh.textContent = 'REFRESH';
    refresh.addEventListener('click', onBrowse);
    const close = document.createElement('button');
    close.textContent = 'CLOSE  ✕';
    close.addEventListener('click', () => this.closeLobby());
    tools.append(refresh, close);
    bar.append(barTitle, tools);
    this.lobbyList = document.createElement('div');
    this.lobbyList.className = 'lobby-list';
    const windowFoot = document.createElement('div');
    windowFoot.className = 'window-foot';
    windowFoot.textContent = 'ROOMS UPDATE AUTOMATICALLY · PICK ONE TO JOIN';
    this.lobbyWindow.append(bar, this.lobbyList, windowFoot);
    this.overlay.appendChild(this.lobbyWindow);

    select('play');
    this.updateProfileUI();
    this.setRooms(this.currentRooms);
    this.nameInput?.focus();
  }

  private renderPanel(panel: string, content: HTMLElement): void {
    content.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'panel hud-panel';
    content.appendChild(card);

    if (panel === 'play') {
      card.innerHTML = `
        <h2 class="heading-font">PLAY</h2>
        <div class="sub">PICK A SKY AND START A DOGFIGHT</div>
      `;
      const modeLabel = document.createElement('div');
      modeLabel.className = 'field-label';
      modeLabel.textContent = 'GAME MODE';
      const modeSwitch = document.createElement('div');
      modeSwitch.className = 'mode-switch';
      const modes: { id: GameMode; title: string; sub: string }[] = [
        { id: 'ffa', title: 'FREE FOR ALL', sub: 'Every pilot for themselves' },
        { id: 'tdm', title: 'TEAM DEATHMATCH', sub: 'Blue squadron vs Red squadron' },
      ];
      for (const option of modes) {
        const button = document.createElement('button');
        button.className = `mode-btn${this.selectedMode === option.id ? ' selected' : ''}`;
        button.dataset.mode = option.id;
        button.innerHTML = `<b>${option.title}</b><small>${option.sub}</small>`;
        button.addEventListener('click', () => {
          this.selectedMode = option.id;
          for (const other of modeSwitch.children) other.classList.toggle('selected', other === button);
        });
        modeSwitch.appendChild(button);
      }
      card.append(modeLabel, modeSwitch);

      const nameLabel = document.createElement('label');
      nameLabel.className = 'field-label';
      nameLabel.textContent = 'PILOT NAME';
      const nameInput = document.createElement('input');
      nameInput.className = 'menu-input';
      nameInput.maxLength = 16;
      nameInput.placeholder = 'e.g. Ace Pilot';
      nameInput.value = this.profiles.active().name;
      this.nameInput = nameInput;
      nameInput.addEventListener('input', () => {
        this.profiles.rename(nameInput.value);
        this.updateProfileUI();
      });

      const actions = document.createElement('div');
      actions.className = 'menu-actions';
      const createButton = document.createElement('button');
      createButton.className = 'btn btn-primary';
      createButton.textContent = 'CREATE ROOM';
      const browse = document.createElement('button');
      browse.className = 'btn btn-secondary';
      browse.textContent = 'BROWSE ROOMS';
      this.browseButton = browse;
      actions.append(createButton, browse);

      const joinBox = document.createElement('div');
      joinBox.className = 'join-box';
      const joinLabel = document.createElement('label');
      joinLabel.className = 'field-label';
      joinLabel.textContent = 'JOIN BY CODE';
      const joinRow = document.createElement('div');
      joinRow.className = 'join-row';
      const codeInput = document.createElement('input');
      codeInput.className = 'menu-input';
      codeInput.maxLength = 12;
      codeInput.placeholder = 'e.g. TIGER';
      codeInput.value = this.pendingCode;
      this.codeInput = codeInput;
      const joinButton = document.createElement('button');
      joinButton.className = 'btn btn-join';
      joinButton.textContent = 'JOIN';
      joinRow.append(codeInput, joinButton);
      joinBox.append(joinLabel, joinRow);

      card.append(nameLabel, nameInput, actions, joinBox);

      const name = (): string => normaliseCallsign(nameInput.value) || 'Pilot';
      const start = (code: string): Promise<boolean> => {
        const requested = code.trim().toUpperCase();
        return Promise.resolve(this.onJoinHandler(name(), requested)).then((ok) => {
          const joined = ok !== false;
          if (joined) this.hideOverlay();
          return joined;
        });
      };
      this.nameGetter = name;
      this.joinHandler = (_pilotName, code) => start(code);
      createButton.addEventListener('click', () => {
        this.hideOverlay();
        this.onCreateHandler(name(), this.selectedMode);
      });
      browse.addEventListener('click', () => {
        this.onBrowseHandler();
        this.openLobby();
      });
      joinButton.addEventListener('click', () => void start(codeInput.value));
      codeInput.addEventListener('input', () => joinBox.querySelector('.join-error')?.remove());
      nameInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') createButton.click();
      });
      codeInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') joinButton.click();
      });
      this.setRooms(this.currentRooms);
      return;
    }

    this.nameInput = null;
    this.codeInput = null;
    this.browseButton = null;

    if (panel === 'garage') {
      card.innerHTML = `
        <h2 class="heading-font">GARAGE</h2>
        <div class="sub">PICK YOUR WARBIRD COLOUR</div>
      `;
      const label = document.createElement('div');
      label.className = 'field-label';
      label.textContent = 'SQUADRON COLOUR';
      const swatches = document.createElement('div');
      swatches.className = 'swatches';
      PILOT_COLORS.forEach((color, index) => {
        const swatch = document.createElement('button');
        swatch.className = `swatch${index === this.activeColor ? ' active' : ''}`;
        swatch.style.background = hexColor(index);
        swatch.title = `Colour ${index + 1}`;
        swatch.addEventListener('click', () => {
          this.activeColor = index;
          for (const other of swatches.children) other.classList.remove('active');
          swatch.classList.add('active');
          this.previewColorHandler?.(color);
        });
        swatches.appendChild(swatch);
      });
      const foot = document.createElement('div');
      foot.className = 'menu-foot';
      foot.textContent = 'YOUR HOST ASSIGNS YOUR FLIGHT COLOUR WHEN THE MATCH BEGINS.';
      card.append(label, swatches, foot);
      return;
    }

    if (panel === 'settings') {
      card.innerHTML = `
        <h2 class="heading-font">SETTINGS</h2>
        <div class="sub">FLIGHT SCHOOL · CONTROLS</div>
      `;
      const controls: [string, string][] = [
        ['AIM', 'MOUSE'],
        ['THROTTLE', 'W / S'],
        ['ROLL', 'A / D'],
        ['AFTERBURNER', 'SPACE'],
        ['FIRE CANNONS', 'LEFT CLICK'],
        ['ZOOM IN', 'RIGHT MOUSE'],
      ];
      const list = document.createElement('div');
      list.className = 'control-list';
      for (const [label, key] of controls) {
        const row = document.createElement('div');
        row.className = 'control-row';
        const name = document.createElement('span');
        name.textContent = label;
        const value = document.createElement('b');
        value.textContent = key;
        row.append(name, value);
        list.appendChild(row);
      }
      const foot = document.createElement('div');
      foot.className = 'menu-foot';
      foot.textContent = 'PEER-TO-PEER DOGFIGHTING · NO SERVER REQUIRED · ESC CLOSES WINDOWS';
      card.append(list, foot);
      return;
    }

    if (panel === 'leaderboards') {
      card.innerHTML = `
        <h2 class="heading-font">LEADERBOARDS</h2>
        <div class="sub">TOP PILOTS · LAST MATCH</div>
      `;
      if (this.lastStandings.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'board-empty';
        empty.textContent = 'NO MATCHES RECORDED YET — HIT PLAY TO GET AIRBORNE';
        card.appendChild(empty);
      } else {
        this.lastStandings.slice(0, 5).forEach((entry, i) => {
          const row = document.createElement('div');
          row.className = `board-row${i === 0 ? ' mvp' : ''}`;
          const name = document.createElement('span');
          name.textContent = `${i === 0 ? '★ ' : `${i + 1}. `}${entry.name}`;
          const score = document.createElement('span');
          score.textContent = `${entry.kills} K / ${entry.deaths} D`;
          row.append(name, score);
          card.appendChild(row);
        });
      }
      const career = document.createElement('div');
      career.className = 'menu-foot';
      const pilot = this.profiles.active();
      career.textContent = `${pilot.name.toUpperCase()} · LEVEL ${pilot.level} · ${pilot.kills} PILOT KILLS · ${pilot.botKills} BOT KILLS`;
      card.appendChild(career);
      return;
    }

    if (panel === 'account') {
      const render = (status = ''): void => {
        card.innerHTML = `
          <h2 class="heading-font">PILOT ACCOUNT</h2>
          <div class="sub">ONE PILOT · ENCRYPTED LOCAL VAULT</div>
        `;
        const pilot = this.profiles.active();
        const level = this.profiles.currentLevel();
        const progress = levelProgress(this.profiles.currentXp());
        const stats = document.createElement('div');
        stats.className = 'account-stats';
        stats.innerHTML =
          `LEVEL ${level} · ${progress.current}/${progress.needed} XP TO LEVEL ${level + 1}<br>` +
          `${this.profiles.currentKills()} PILOT KILLS · ${this.profiles.currentBotKills()} BOT KILLS`;
        card.appendChild(stats);

        const label = document.createElement('div');
        label.className = 'field-label';
        label.textContent = 'PILOT CALLSIGN';
        const input = document.createElement('input');
        input.className = 'menu-input';
        input.maxLength = 16;
        input.value = pilot.name;
        const save = document.createElement('button');
        save.className = 'btn btn-primary';
        save.textContent = 'SAVE CALLSIGN';
        save.style.marginTop = '9px';
        save.style.width = '100%';
        const saveName = (): void => {
          this.profiles.rename(input.value);
          render(`PILOT ${this.profiles.active().name.toUpperCase()} SAVED`);
        };
        save.addEventListener('click', saveName);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') saveName();
        });
        card.append(label, input, save);

        const actions = document.createElement('div');
        actions.className = 'menu-actions';
        const reset = document.createElement('button');
        reset.className = 'btn btn-secondary';
        reset.textContent = 'RESET PROGRESS';
        reset.addEventListener('click', () => {
          this.profiles.resetProgress();
          render('PILOT PROGRESS RESET');
        });
        const wipe = document.createElement('button');
        wipe.className = 'btn btn-join';
        wipe.textContent = 'DELETE ACCOUNT';
        wipe.addEventListener('click', () => {
          this.profiles.resetAccount();
          render('ACCOUNT DELETED · NEW PILOT CREATED');
        });
        actions.append(reset, wipe);
        card.appendChild(actions);

        const statusText = document.createElement('div');
        statusText.className = 'status-text';
        statusText.textContent = status;
        card.appendChild(statusText);
        this.updateProfileUI();
      };
      render();
      return;
    }

    // Quit
    card.innerHTML = `
      <h2 class="heading-font">QUIT</h2>
      <div class="sub">LEAVE THE HANGAR</div>
    `;
    const message = document.createElement('div');
    message.className = 'board-empty';
    message.textContent = 'THANKS FOR FLYING, PILOT. YOUR SQUADRON WILL MISS YOU.';
    const actions = document.createElement('div');
    actions.className = 'menu-actions';
    const closeTab = document.createElement('button');
    closeTab.className = 'btn btn-primary';
    closeTab.textContent = 'CLOSE TAB';
    closeTab.addEventListener('click', () => window.close());
    const back = document.createElement('button');
    back.className = 'btn btn-secondary';
    back.textContent = 'KEEP FLYING';
    back.addEventListener('click', () => {
      const play = this.menuShell?.querySelector<HTMLButtonElement>('.nav-btn[data-panel="play"]');
      play?.click();
    });
    actions.append(closeTab, back);
    card.append(message, actions);
  }

  /** Shown when a manually entered code has no open room behind it. */
  showJoinError(code: string): void {
    const joinBox = this.menuShell?.querySelector<HTMLElement>('.join-box');
    if (!joinBox) return;
    let error = joinBox.querySelector<HTMLElement>('.join-error');
    if (!error) {
      error = document.createElement('div');
      error.className = 'join-error';
      joinBox.appendChild(error);
    }
    error.textContent = `ROOM ${code || '—'} IS NOT OPEN. CHECK THE CODE OR CREATE A ROOM.`;
    window.setTimeout(() => error?.remove(), 6000);
  }

  openLobby(): void {
    if (!this.lobbyWindow) return;
    if (this.menuShell) this.menuShell.style.display = 'none';
    this.lobbyWindow.style.display = 'block';
    this.renderRooms();
  }

  closeLobby(): void {
    if (!this.lobbyWindow) return;
    this.lobbyWindow.style.display = 'none';
    if (this.menuShell) this.menuShell.style.display = 'block';
  }

  setRooms(rooms: readonly LobbyRoom[]): void {
    this.currentRooms = [...rooms];
    if (this.browseButton) {
      this.browseButton.textContent = rooms.length ? `BROWSE ROOMS  (${rooms.length})` : 'BROWSE ROOMS';
    }
    this.renderRooms();
  }

  private renderRooms(): void {
    if (!this.lobbyList) return;
    this.lobbyList.innerHTML = '';
    if (this.currentRooms.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lobby-empty';
      empty.textContent = 'NO OPEN ROOMS — CREATE ONE AND INVITE A FRIEND';
      this.lobbyList.appendChild(empty);
      return;
    }
    for (const room of this.currentRooms) {
      const row = document.createElement('div');
      row.className = 'lobby-row';
      const info = document.createElement('div');
      const code = document.createElement('div');
      code.className = 'lobby-code';
      code.textContent = room.code;
      const meta = document.createElement('div');
      meta.className = 'lobby-meta';
      meta.textContent = `HOST ${room.hostName}  ·  ${room.players} PILOT${room.players === 1 ? '' : 'S'}`;
      const modeTag = document.createElement('span');
      modeTag.className = 'mode-tag';
      modeTag.textContent = room.mode === 'tdm' ? '  ·  TDM' : '  ·  FFA';
      meta.appendChild(modeTag);
      info.append(code, meta);
      const button = document.createElement('button');
      button.className = 'lobby-join';
      button.textContent = 'JOIN';
      button.addEventListener('click', () => this.joinHandler(this.nameGetter(), room.code));
      row.append(info, button);
      this.lobbyList.appendChild(row);
    }
  }

  setRoomCode(code: string): void {
    this.roomBadge.style.display = 'block';
    this.roomBadge.textContent = `ROOM ${code}  ·  ${this.gameMode === 'tdm' ? 'TDM' : 'FFA'}  `;
    const button = document.createElement('button');
    button.textContent = 'COPY LINK';
    button.addEventListener('click', () => {
      const link = `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;
      void navigator.clipboard?.writeText(link);
      button.textContent = 'COPIED';
    });
    this.roomBadge.appendChild(button);
  }

  showPodium(standings: readonly StandingEntry[], countdownMs: number, mode: GameMode = this.gameMode): void {
    this.overlay.innerHTML = '';
    this.overlay.style.display = 'flex';
    this.pauseCard = null;
    this.overlay.classList.remove('pause-mode');
    document.body.classList.remove('paused', 'playing');
    this.hideLeaderboard();
    this.hideKillBanner();
    this.levelToast.classList.remove('show');
    this.levelToastTimer = 0;
    this.hideRespawn();
    this.setInvulnerability(false);
    this.hideBoundsWarning();
    this.damageIndicator.style.opacity = '0';
    this.damageTimer = 0;
    const card = document.createElement('div');
    card.className = 'card menu-card hud-panel';
    card.id = 'podium';
    const heading = document.createElement('h2');
    heading.className = 'heading-font';
    heading.textContent = 'MATCH OVER';
    card.appendChild(heading);
    if (mode === 'tdm') {
      let blue = 0;
      let red = 0;
      for (const entry of standings) {
        if (entry.team === 'blue') blue += entry.kills;
        else if (entry.team === 'red') red += entry.kills;
      }
      const banner = document.createElement('div');
      banner.className = 'podium-banner';
      banner.textContent = blue === red
        ? `DRAW  ${blue} – ${red}`
        : `${blue > red ? 'BLUE TEAM WINS' : 'RED TEAM WINS'}  ${blue} – ${red}`;
      banner.style.color = blue > red ? '#6fb6ff' : red > blue ? '#ff8080' : '#ffe066';
      card.appendChild(banner);
    }
    standings.slice(0, 5).forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = `podium-row${i === 0 ? ' mvp' : ''}`;
      const left = document.createElement('span');
      left.textContent = `${i === 0 ? 'MVP  ' : `${i + 1}.  `}${entry.name}`;
      const right = document.createElement('span');
      right.textContent = `${entry.kills} K  /  ${entry.deaths} D`;
      row.append(left, right);
      card.appendChild(row);
    });

    // Match completion banks staged XP and shows the pilot's progression.
    const commit = this.profiles.commitMatch();
    this.updateProfileUI();
    const progress = levelProgress(this.profiles.currentXp());
    const level = this.profiles.currentLevel();
    const progression = document.createElement('div');
    progression.className = 'podium-progress';
    const progressLabel = document.createElement('div');
    progressLabel.className = 'podium-progress-label';
    progressLabel.textContent =
      `PILOT LEVEL ${level} · ${this.profiles.currentKills()} PILOT KILLS · ${this.profiles.currentBotKills()} BOT KILLS`;
    const progressSub = document.createElement('div');
    progressSub.className = 'podium-progress-sub';
    progressSub.textContent = `${progress.current} / ${progress.needed} XP TO LEVEL ${level + 1}`;
    const bar = document.createElement('div');
    bar.className = 'xp-bar';
    const fill = document.createElement('i');
    fill.style.width = `${Math.round(progress.ratio * 100)}%`;
    bar.appendChild(fill);
    progression.append(progressLabel, progressSub, bar);
    if (commit.leveledUp) {
      const levelUp = document.createElement('div');
      levelUp.className = 'podium-levelup';
      levelUp.textContent = `★ LEVEL UP! PILOT LEVEL ${commit.level} ★`;
      progression.appendChild(levelUp);
    }
    card.appendChild(progression);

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
    this.matchBotKills = 0;
    this.gameHud.style.display = 'block';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = '';
    this.pauseCard = null;
    this.overlay.classList.remove('pause-mode');
    document.body.classList.remove('paused');
    document.body.classList.add('playing');
    this.hideLeaderboard();
    this.hideKillBanner();
    this.levelToast.classList.remove('show');
    this.levelToastTimer = 0;
    this.hideRespawn();
    this.setInvulnerability(false);
    this.hideBoundsWarning();
    this.damageIndicator.style.opacity = '0';
    this.damageTimer = 0;
    this.menuShell = null;
    this.menuCard = null;
    this.lobbyWindow = null;
    this.lobbyList = null;
    this.browseButton = null;
    this.nameInput = null;
    this.codeInput = null;
    this.profileNameEl = null;
    this.profileLevelEl = null;
    this.xpFillEl = null;
    this.levelBadges = [];
  }

  updateMatch(remainingMs: number, players: readonly EntityState[], localId: string): void {
    this.timer.style.display = 'block';
    const total = Math.max(0, Math.ceil(remainingMs / 1000));
    this.timer.textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;

    let blue = 0;
    let red = 0;
    let localKills = 0;
    let topKills = 0;
    for (const player of players) {
      if (this.gameMode === 'tdm') {
        if (player.team === 'blue') blue += player.kills;
        else if (player.team === 'red') red += player.kills;
      }
      topKills = Math.max(topKills, player.kills);
      if (player.id === localId) {
        localKills = player.kills;
        this.localTeam = player.team;
      }
    }

    const displayedLocalKills = localKills + this.matchBotKills;
    topKills = Math.max(topKills, displayedLocalKills);
    if (this.gameMode === 'tdm') {
      if (this.localTeam === 'blue') blue += this.matchBotKills;
      else if (this.localTeam === 'red') red += this.matchBotKills;
      this.leftFlag.classList.remove('hidden');
      this.rightFlag.classList.remove('hidden');
      this.leftCaption.textContent = '';
      this.rightCaption.textContent = '';
      this.blueScore.textContent = String(blue);
      this.redScore.textContent = String(red);
    } else {
      this.leftFlag.classList.add('hidden');
      this.rightFlag.classList.add('hidden');
      this.leftCaption.textContent = 'YOU';
      this.rightCaption.textContent = 'TOP';
      this.blueScore.textContent = String(displayedLocalKills);
      this.redScore.textContent = String(topKills);
    }

    this.allStandings = [...players]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map((player) => ({
        name: player.name,
        kills: player.kills + (player.id === localId ? this.matchBotKills : 0),
        deaths: player.deaths,
        team: player.team,
        level: player.level,
        isLocal: player.id === localId,
      }));
    const sorted = this.allStandings.slice(0, 5);
    this.lastStandings = sorted;
    if (this.leaderboardVisible) this.renderLeaderboard();
    this.scoreboard.innerHTML = '';
    for (const player of sorted) {
      const row = document.createElement('div');
      row.className = `score-row${player.isLocal ? ' local' : ''}${player.team ? ` team-${player.team}` : ''}`;
      const left = document.createElement('span');
      left.textContent = player.name;
      const right = document.createElement('span');
      right.textContent = `${player.kills} / ${player.deaths}`;
      row.append(left, right);
      this.scoreboard.appendChild(row);
    }
  }

  addKill(killerName: string, victimName: string, killerTeam?: Team, isLocal = false, victimIsBot = false): void {
    const row = document.createElement('div');
    row.className = `kill-row${killerTeam ? ` team-${killerTeam}` : ''}${isLocal ? ' local' : ''}`;
    const killer = document.createElement('span');
    killer.className = 'killer';
    if (isLocal) {
      const tag = document.createElement('span');
      tag.className = 'you-tag';
      tag.textContent = 'YOU';
      killer.appendChild(tag);
    }
    killer.appendChild(document.createTextNode(killerName));
    const glyph = document.createElement('span');
    glyph.className = 'plane-glyph';
    glyph.textContent = '✈';
    const victim = document.createElement('span');
    victim.className = 'victim';
    if (victimIsBot) {
      const tag = document.createElement('span');
      tag.className = 'bot-tag';
      tag.textContent = '[BOT]';
      victim.appendChild(tag);
    }
    victim.appendChild(document.createTextNode(victimName));
    row.append(killer, glyph, victim);
    this.killfeed.appendChild(row);
    this.feedRows.push({ el: row, life: 5 });
    if (this.feedRows.length > 4) this.feedRows.shift()?.el.remove();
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
    if (!best) return { target: null, intercept: null, screen: { x: 0, y: 0, visible: false }, magnet: 0 };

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

  updateEnemyLabels(targets: readonly EnemyLabelTarget[], count: number, camera: THREE.Camera): void {
    for (const label of this.enemyLabels) label.style.display = 'none';
    const w = window.innerWidth;
    const h = window.innerHeight;
    let slot = 0;
    for (let i = 0; i < count && slot < this.enemyLabels.length; i++) {
      const target = targets[i];
      _labelProject.copy(target.pos);
      _labelProject.y += 7;
      _labelProject.project(camera);
      if (_labelProject.z >= 1 || Math.abs(_labelProject.x) > 1 || Math.abs(_labelProject.y) > 1) continue;
      const label = this.enemyLabels[slot++];
      label.style.display = 'block';
      label.style.transform =
        `translate(${( _labelProject.x * 0.5 + 0.5) * w}px, ${(0.5 - _labelProject.y * 0.5) * h}px) translate(-50%, -100%)`;
      if (label.dataset.name !== target.name || label.dataset.bot !== String(target.isBot)) {
        label.dataset.name = target.name;
        label.dataset.bot = String(target.isBot);
        label.replaceChildren();
        if (target.isBot) {
          const tag = document.createElement('span');
          tag.className = 'bot-tag';
          tag.textContent = '[BOT]';
          label.appendChild(tag);
        }
        label.appendChild(document.createTextNode(target.name));
      }
    }
  }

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

  showKillBanner(title: string, subtitle = '+1 KILL'): void {
    const label = this.killBanner.querySelector<HTMLElement>('.kill-banner-title');
    const sub = this.killBanner.querySelector<HTMLElement>('.kill-banner-sub');
    if (label) label.textContent = title;
    if (sub) sub.textContent = subtitle;
    this.killBanner.classList.add('show');
    this.killBannerTimer = 1.2;
  }

  hideKillBanner(): void {
    this.killBanner.classList.remove('show');
    this.killBannerTimer = 0;
  }

  tick(dt: number): void {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarker.style.opacity = '0';
    }
    if (this.killBannerTimer > 0) {
      this.killBannerTimer -= dt;
      if (this.killBannerTimer <= 0) this.killBanner.classList.remove('show');
    }
    if (this.levelToastTimer > 0) {
      this.levelToastTimer -= dt;
      if (this.levelToastTimer <= 0) this.levelToast.classList.remove('show');
    }
    if (this.damageTimer > 0) {
      this.damageTimer -= dt;
      if (this.damageTimer <= 0) this.damageIndicator.style.opacity = '0';
    }
    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      this.respawnCount.textContent = String(Math.max(0, Math.ceil(this.respawnTimer)));
      if (this.respawnTimer <= 0) this.hideRespawn();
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

  /** Red edge flash plus a directional arrow toward the attacker. */
  showDamage(angle = 0): void {
    this.damageArrow.style.transform = `translate(-50%, -50%) rotate(${angle}rad) translateY(-150px)`;
    this.damageIndicator.style.opacity = '1';
    this.damageTimer = 0.6;
  }

  showRespawn(reason: string): void {
    this.respawnTitle.textContent = reason;
    this.respawnScreen.style.display = 'block';
    this.respawnTimer = MATCH.RESPAWN_MS / 1000;
    this.respawnCount.textContent = String(Math.ceil(this.respawnTimer));
  }

  hideRespawn(): void {
    this.respawnScreen.style.display = 'none';
    this.respawnTimer = 0;
  }

  setInvulnerability(active: boolean): void {
    this.spawnShield.style.display = active ? 'block' : 'none';
  }

  /** Warns the pilot and points back toward the arena while leaving bounds. */
  showBoundsWarning(angle: number, seconds: number): void {
    this.boundsWarning.style.display = 'block';
    this.boundsText.textContent = `RETURN TO ARENA · ${Math.max(0, Math.ceil(seconds))}s`;
    this.boundsArrow.style.transform = `translate(-50%, -50%) rotate(${angle}rad) translateY(-120px)`;
  }

  hideBoundsWarning(): void {
    this.boundsWarning.style.display = 'none';
  }

  /** Stages a confirmed kill; XP is only persisted when the match ends. */
  awardKill(isBot: boolean): void {
    const result = this.profiles.stage(isBot ? 'bot' : 'player');
    if (isBot) this.matchBotKills++;
    this.updateProfileUI();
    if (result.leveledUp) {
      const title = this.levelToast.querySelector<HTMLElement>('.level-toast-title');
      const sub = this.levelToast.querySelector<HTMLElement>('.level-toast-sub');
      if (title) title.textContent = 'LEVEL UP!';
      if (sub) sub.textContent = `${this.profiles.active().name.toUpperCase()} · LEVEL ${result.level}`;
      this.levelToast.classList.add('show');
      this.levelToastTimer = 2;
    }
  }

  /** Called when leaving a match early so staged XP is not banked. */
  discardProgress(): void {
    this.profiles.discardMatch();
    this.updateProfileUI();
  }

  private updateProfileUI(): void {
    const pilot = this.profiles.active();
    const level = this.profiles.currentLevel();
    if (this.profileNameEl) this.profileNameEl.textContent = pilot.name.toUpperCase();
    if (this.profileLevelEl) this.profileLevelEl.textContent = String(level);
    if (this.xpFillEl) this.xpFillEl.style.width = `${Math.round(levelProgress(this.profiles.currentXp()).ratio * 100)}%`;
    for (const badge of this.levelBadges) badge.textContent = String(level);
    if (this.hudLevelEl) this.hudLevelEl.textContent = `LVL ${level}`;
    this.hudName.textContent = pilot.name.toUpperCase();
  }
}
