import { CONFIG } from '../config';
import { isGun, LARGEST_MAGAZINE, type GunId } from './guns';
import { cleanName, type JoinRefusal, type MatchEvent, type Phase, type PlayerView, type Snapshot } from './match';
import type { Sense } from './recognizer';
import type { Zone } from './shooting';

/** เปลี่ยนเมื่อข้อความเข้ากันไม่ได้กับเวอร์ชันก่อน */
export const PROTOCOL = 6;

export type ToHost =
  | { type: 'hello'; version: number; token: string; name: string }
  | { type: 'compass'; works: boolean }
  | { type: 'gun'; gun: GunId }
  | { type: 'sense'; sense: Sense }
  | { type: 'claim'; shot: number; target: number; zone: Zone }
  | { type: 'fire'; shot: number; target: number | null; zone: Zone }
  | { type: 'reload' }
  | { type: 'ready'; phase: Phase }
  | { type: 'leave' }
  | { type: 'ping' };

export type ToGuest =
  | { type: 'welcome'; you: number }
  | { type: 'refused'; reason: JoinRefusal | 'version' }
  | { type: 'state'; state: Snapshot }
  | { type: 'event'; event: MatchEvent }
  | { type: 'sense'; id: number; sense: Sense }
  | { type: 'closed' };

// ข้อมูลมาจากเครื่องอื่น ตรวจทุกช่องก่อนใช้ ผิดรูปแบบคืน null แล้วทิ้ง

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e6;
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isZone = (v: unknown): v is Zone => v === 'head' || v === 'body';
const isPhase = (v: unknown): v is Phase => v === 'lobby' || v === 'loading' || v === 'countdown' || v === 'playing';
const within = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;

export function parseToHost(raw: unknown): ToHost | null {
  if (!isObject(raw)) return null;
  switch (raw.type) {
    case 'hello':
      return isCount(raw.version) && isText(raw.token, 64) && raw.token !== '' && isText(raw.name, 200)
        ? { type: 'hello', version: raw.version, token: raw.token, name: raw.name }
        : null;
    case 'compass':
      return typeof raw.works === 'boolean' ? { type: 'compass', works: raw.works } : null;
    case 'gun':
      return isGun(raw.gun) ? { type: 'gun', gun: raw.gun } : null;
    case 'sense': {
      const sense = parseSense(raw.sense);
      return sense && { type: 'sense', sense };
    }
    case 'claim':
      return isCount(raw.shot) && isCount(raw.target) && isZone(raw.zone) ? { type: 'claim', shot: raw.shot, target: raw.target, zone: raw.zone } : null;
    case 'fire':
      return isCount(raw.shot) && (raw.target === null || isCount(raw.target)) && isZone(raw.zone)
        ? { type: 'fire', shot: raw.shot, target: raw.target, zone: raw.zone }
        : null;
    case 'ready':
      return isPhase(raw.phase) ? { type: 'ready', phase: raw.phase } : null;
    case 'reload':
    case 'leave':
    case 'ping':
      return { type: raw.type };
    default:
      return null;
  }
}

export function parseToGuest(raw: unknown): ToGuest | null {
  if (!isObject(raw)) return null;
  switch (raw.type) {
    case 'welcome':
      return isCount(raw.you) ? { type: 'welcome', you: raw.you } : null;
    case 'refused':
      return raw.reason === 'full' || raw.reason === 'playing' || raw.reason === 'version' ? { type: 'refused', reason: raw.reason } : null;
    case 'state': {
      const state = parseState(raw.state);
      return state && { type: 'state', state };
    }
    case 'event': {
      const event = parseEvent(raw.event);
      return event && { type: 'event', event };
    }
    case 'sense': {
      const sense = parseSense(raw.sense);
      return sense && isCount(raw.id) ? { type: 'sense', id: raw.id, sense } : null;
    }
    case 'closed':
      return { type: 'closed' };
    default:
      return null;
  }
}

function parseState(raw: unknown): Snapshot | null {
  if (!isObject(raw) || !isPhase(raw.phase) || !isCount(raw.round) || !Array.isArray(raw.players)) return null;
  if (typeof raw.startsInMs !== 'number' || !(raw.startsInMs >= 0 && raw.startsInMs <= CONFIG.room.countdownMs)) return null;
  if (raw.winner !== null && !isCount(raw.winner)) return null;
  if (raw.players.length > CONFIG.room.maxPlayers) return null;
  const players: PlayerView[] = [];
  for (const p of raw.players as unknown[]) {
    if (!isObject(p) || !isCount(p.id) || !isText(p.name, 200) || !isCount(p.hp) || typeof p.online !== 'boolean' || typeof p.ready !== 'boolean') return null;
    if (typeof p.compass !== 'boolean' || !isGun(p.gun)) return null;
    players.push({ id: p.id, name: cleanName(p.name), gun: p.gun, compass: p.compass, hp: Math.min(p.hp, CONFIG.damage.maxHp), online: p.online, ready: p.ready });
  }
  return { phase: raw.phase, startsInMs: raw.startsInMs, round: raw.round, winner: raw.winner, players };
}

function parseSense(raw: unknown): Sense | null {
  if (!isObject(raw) || !Array.isArray(raw.sees) || raw.sees.length > CONFIG.detector.numPoses || !within(raw.halfFov, 0, 1.6)) return null;
  if (raw.yaw !== null && !within(raw.yaw, -10, 10)) return null;
  if ((raw.north !== null && !within(raw.north, -10, 10)) || !isCount(raw.zero)) return null;
  if (raw.walking !== null && !within(raw.walking, 0, 1)) return null;
  const sees: { bearing: number; range: number }[] = [];
  for (const s of raw.sees as unknown[]) {
    if (!isObject(s) || !within(s.bearing, -20, 20) || !within(s.range, 0.01, 1000)) return null;
    sees.push({ bearing: s.bearing, range: s.range });
  }
  return { yaw: raw.yaw, north: raw.north, zero: raw.zero, halfFov: raw.halfFov, walking: raw.walking, sees };
}

function parseEvent(raw: unknown): MatchEvent | null {
  if (!isObject(raw) || !isCount(raw.by)) return null;
  if (raw.type === 'rejected') return isCount(raw.ammo) && raw.ammo <= LARGEST_MAGAZINE ? { type: 'rejected', by: raw.by, ammo: raw.ammo } : null;
  if (raw.type !== 'shot' || !isCount(raw.target) || !isZone(raw.zone) || !isCount(raw.damage) || !isCount(raw.hp)) return null;
  return { type: 'shot', by: raw.by, target: raw.target, zone: raw.zone, damage: raw.damage, hp: raw.hp };
}
