/**
 * One pilot account per browser, stored in an encrypted local vault. XP earned
 * during a match is staged and only committed when the match ends normally —
 * quitting early throws it away. Level and callsign are shared with the room.
 */

export interface PilotAccount {
  name: string;
  level: number;
  xp: number;
  kills: number;
  botKills: number;
  createdAt: number;
}

export type KillKind = 'player' | 'bot';

const VAULT_KEY = 'ace-brawl-pilot-vault-v1';
const CIPHER_KEY = 'ace-brawl-pilot-vault-2026';
export const XP_PER_PLAYER_KILL = 100;
export const XP_PER_BOT_KILL = 60;

/** XP needed to advance from `level` to `level + 1`. */
export function xpForNextLevel(level: number): number {
  return 300 + Math.max(0, level - 1) * 150;
}

/** Total XP earned before reaching `level`. */
export function xpBeforeLevel(level: number): number {
  let total = 0;
  for (let current = 1; current < level; current++) total += xpForNextLevel(current);
  return total;
}

export function levelForXp(xp: number): number {
  let level = 1;
  let remaining = Math.max(0, xp);
  while (level < 100 && remaining >= xpForNextLevel(level)) {
    remaining -= xpForNextLevel(level);
    level++;
  }
  return level;
}

export function levelProgress(xp: number): { current: number; needed: number; ratio: number } {
  const level = levelForXp(xp);
  const needed = xpForNextLevel(level);
  const current = Math.min(needed, Math.max(0, xp - xpBeforeLevel(level)));
  return { current, needed, ratio: needed > 0 ? current / needed : 0 };
}

export function normaliseCallsign(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 16);
}

function generatedName(): string {
  return `Pilot${Math.floor(1000 + Math.random() * 9000)}`;
}

/** Lightweight at-rest cipher for the local vault (no server secret exists). */
function encrypt(text: string): string {
  const encoded = encodeURIComponent(text);
  let out = '';
  for (let i = 0; i < encoded.length; i++) {
    out += String.fromCharCode(encoded.charCodeAt(i) ^ CIPHER_KEY.charCodeAt(i % CIPHER_KEY.length));
  }
  return btoa(out);
}

function decrypt(payload: string): string {
  const raw = atob(payload);
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    out += String.fromCharCode(raw.charCodeAt(i) ^ CIPHER_KEY.charCodeAt(i % CIPHER_KEY.length));
  }
  return decodeURIComponent(out);
}

interface StagedProgress {
  xp: number;
  kills: number;
  botKills: number;
}

export interface AwardResult {
  leveledUp: boolean;
  level: number;
}

/** Owns the single encrypted pilot vault and in-match staged progression. */
export class PilotProfiles {
  private account: PilotAccount;
  private staged: StagedProgress = { xp: 0, kills: 0, botKills: 0 };

  constructor() {
    let loaded: Partial<PilotAccount> | null = null;
    try {
      const payload = localStorage.getItem(VAULT_KEY);
      if (payload) loaded = JSON.parse(decrypt(payload)) as Partial<PilotAccount>;
    } catch {
      // Corrupt or inaccessible vault: start with a fresh pilot.
    }
    this.account = {
      name: normaliseCallsign(loaded?.name ?? '') || generatedName(),
      level: Number.isFinite(loaded?.level) ? Math.max(1, Math.floor(loaded!.level as number)) : 1,
      xp: Number.isFinite(loaded?.xp) ? Math.max(0, Math.floor(loaded!.xp as number)) : 0,
      kills: Number.isFinite(loaded?.kills) ? Math.max(0, Math.floor(loaded!.kills as number)) : 0,
      botKills: Number.isFinite(loaded?.botKills) ? Math.max(0, Math.floor(loaded!.botKills as number)) : 0,
      createdAt: Number.isFinite(loaded?.createdAt) ? Number(loaded!.createdAt) : Date.now(),
    };
    this.account.level = levelForXp(this.account.xp);
    this.save();
  }

  active(): PilotAccount {
    return this.account;
  }

  /** Callsigns identify the single account; duplicates can't exist by design. */
  rename(name: string): boolean {
    const cleaned = normaliseCallsign(name);
    if (!cleaned) return false;
    this.account.name = cleaned;
    this.save();
    return true;
  }

  /** XP/kills earned so far in the current match (not yet persisted). */
  currentXp(): number {
    return this.account.xp + this.staged.xp;
  }

  currentLevel(): number {
    return levelForXp(this.currentXp());
  }

  currentKills(): number {
    return this.account.kills + this.staged.kills;
  }

  currentBotKills(): number {
    return this.account.botKills + this.staged.botKills;
  }

  /** Stages a confirmed kill; nothing is written to the vault yet. */
  stage(kind: KillKind): AwardResult {
    const before = this.currentLevel();
    this.staged.xp += kind === 'player' ? XP_PER_PLAYER_KILL : XP_PER_BOT_KILL;
    if (kind === 'player') this.staged.kills++;
    else this.staged.botKills++;
    const level = this.currentLevel();
    return { leveledUp: level > before, level };
  }

  /** Commits staged progress — called only when a match finishes. */
  commitMatch(): AwardResult {
    const before = this.account.level;
    this.account.xp += this.staged.xp;
    this.account.kills += this.staged.kills;
    this.account.botKills += this.staged.botKills;
    this.staged = { xp: 0, kills: 0, botKills: 0 };
    this.account.level = levelForXp(this.account.xp);
    this.save();
    return { leveledUp: this.account.level > before, level: this.account.level };
  }

  /** Throws away staged progress — called when a match is quit early. */
  discardMatch(): void {
    this.staged = { xp: 0, kills: 0, botKills: 0 };
  }

  resetProgress(): void {
    this.discardMatch();
    this.account.level = 1;
    this.account.xp = 0;
    this.account.kills = 0;
    this.account.botKills = 0;
    this.save();
  }

  /** Deletes the account data and starts over with a new callsign. */
  resetAccount(): void {
    this.resetProgress();
    this.account.name = generatedName();
    this.account.createdAt = Date.now();
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(VAULT_KEY, encrypt(JSON.stringify(this.account)));
    } catch {
      // Ignore storage failures; the pilot still works for this session.
    }
  }
}
