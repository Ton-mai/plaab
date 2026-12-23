import { CONFIG } from '../config';
import { cleanName, type JoinRefusal, type MatchEvent, type Phase, type PlayerView, type Snapshot } from './match';
import { isShirt, type Shirt } from './shirts';
import type { Zone } from './shooting';

/** เปลี่ยนเมื่อข้อความเข้ากันไม่ได้กับเวอร์ชันก่อน */
export const PROTOCOL = 2;

export type ToHost =
  | { type: 'hello'; version: number; token: string; name: string }
  | { type: 'shirt'; shirt: Shirt }
  | { type: 'fire'; target: number | null; zone: Zone }
  | { type: 'reload' }
  | { type: 'ready' }
  | { type: 'leave' }
  | { type: 'ping' };

export type ToGuest =
  | { type: 'welcome'; you: number }
  | { type: 'refused'; reason: JoinRefusal | 'version' }
  | { type: 'state'; state: Snapshot }
  | { type: 'event'; event: MatchEvent }
  | { type: 'closed' };

// ข้อมูลมาจากเครื่องอื่น ตรวจทุกช่องก่อนใช้ ผิดรูปแบบคืน null แล้วทิ้ง

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e6;
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isZone = (v: unknown): v is Zone => v === 'head' || v === 'body';
const isPhase = (v: unknown): v is Phase => v === 'lobby' || v === 'loading' || v === 'countdown' || v === 'playing';

export function parseToHost(raw: unknown): ToHost | null {
  if (!isObject(raw)) return null;
  switch (raw.type) {
    case 'hello':
      return isCount(raw.version) && isText(raw.token, 64) && raw.token !== '' && isText(raw.name, 200)
        ? { type: 'hello', version: raw.version, token: raw.token, name: raw.name }
        : null;
    case 'shirt':
      return isShirt(raw.shirt) ? { type: 'shirt', shirt: raw.shirt } : null;
    case 'fire':
      return (raw.target === null || isCount(raw.target)) && isZone(raw.zone) ? { type: 'fire', target: raw.target, zone: raw.zone } : null;
    case 'reload':
    case 'ready':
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
    if (p.shirt !== null && !isShirt(p.shirt)) return null;
    players.push({ id: p.id, name: cleanName(p.name), shirt: p.shirt, hp: Math.min(p.hp, CONFIG.damage.maxHp), online: p.online, ready: p.ready });
  }
  return { phase: raw.phase, startsInMs: raw.startsInMs, round: raw.round, winner: raw.winner, players };
}

function parseEvent(raw: unknown): MatchEvent | null {
  if (!isObject(raw) || !isCount(raw.by)) return null;
  if (raw.type === 'rejected') return isCount(raw.ammo) && raw.ammo <= CONFIG.weapon.magazine ? { type: 'rejected', by: raw.by, ammo: raw.ammo } : null;
  if (raw.type !== 'shot' || !isCount(raw.target) || !isZone(raw.zone) || !isCount(raw.damage) || !isCount(raw.hp)) return null;
  return { type: 'shot', by: raw.by, target: raw.target, zone: raw.zone, damage: raw.damage, hp: raw.hp };
}
