import { CONFIG } from '../config';
import { isGun, LARGEST_MAGAZINE, type GunId } from './guns';
import { cleanName, type JoinRefusal, type MatchEvent, type Phase, type PlayerView, type Snapshot } from './match';
import type { Glimpse, Sense } from './recognizer';
import { isMinutes, isMode, type Score, type Team } from './rules';
import type { Zone } from './shooting';
import { isSkill, LONGEST_SKILL_MS, type SkillId } from './skills';

/** เปลี่ยนเมื่อข้อความเข้ากันไม่ได้กับเวอร์ชันก่อน */
export const PROTOCOL = 9;

export type ToHost =
  | { type: 'hello'; version: number; token: string; name: string }
  | { type: 'compass'; works: boolean }
  | { type: 'gun'; gun: GunId }
  | { type: 'team'; team: Team }
  | { type: 'skill'; skill: SkillId }
  | { type: 'level'; level: number }
  | { type: 'sense'; sense: Sense }
  | { type: 'claim'; shot: number; target: number; zone: Zone }
  | { type: 'fire'; shot: number; target: number | null; zone: Zone }
  | { type: 'reload' }
  | { type: 'heal' }
  | { type: 'cast' }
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
const isTeam = (v: unknown): v is Team => v === 0 || v === 1;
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
    case 'team':
      return isTeam(raw.team) ? { type: 'team', team: raw.team } : null;
    case 'skill':
      return isSkill(raw.skill) ? { type: 'skill', skill: raw.skill } : null;
    case 'level':
      return isCount(raw.level) ? { type: 'level', level: raw.level } : null;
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
    case 'heal':
    case 'cast':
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
  const { countdownMs, maxPlayers, minutes, backMs, safeMs } = CONFIG.room;
  const { rules, winners, wanted, teamKills } = raw;
  if (!isObject(rules) || !isMode(rules.mode) || !isMinutes(rules.minutes) || typeof rules.teams !== 'boolean') return null;
  if (!within(raw.startsInMs, 0, countdownMs) || !within(raw.endsInMs, 0, Math.max(...minutes) * 60_000)) return null;
  if (winners !== null && !(Array.isArray(winners) && winners.length <= maxPlayers && winners.every(isCount))) return null;
  if (wanted !== null && !isCount(wanted)) return null;
  if (!Array.isArray(teamKills) || !isCount(teamKills[0]) || !isCount(teamKills[1])) return null;
  if (raw.players.length > maxPlayers) return null;
  const players: PlayerView[] = [];
  for (const p of raw.players as unknown[]) {
    if (!isObject(p) || !isCount(p.id) || !isText(p.name, 200) || !isCount(p.hp) || typeof p.online !== 'boolean' || typeof p.ready !== 'boolean') return null;
    if (typeof p.compass !== 'boolean' || typeof p.kit !== 'boolean' || !isGun(p.gun) || !isTeam(p.team)) return null;
    if (!within(p.backInMs, 0, backMs) || !within(p.safeInMs, 0, safeMs)) return null;
    if (!isSkill(p.skill) || !within(p.charge, 0, 1) || !within(p.skillInMs, 0, LONGEST_SKILL_MS) || !isCount(p.level)) return null;
    const score = parseScore(p.score);
    if (!score) return null;
    players.push({
      id: p.id, name: cleanName(p.name), gun: p.gun, skill: p.skill, charge: p.charge, skillInMs: p.skillInMs, level: p.level, team: p.team, compass: p.compass, hp: Math.min(p.hp, CONFIG.damage.maxHp), kit: p.kit, score,
      backInMs: p.backInMs, safeInMs: p.safeInMs, online: p.online, ready: p.ready,
    });
  }
  return {
    phase: raw.phase, rules: { mode: rules.mode, minutes: rules.minutes, teams: rules.teams }, startsInMs: raw.startsInMs, endsInMs: raw.endsInMs, round: raw.round, winners,
    wanted, teamKills: [teamKills[0], teamKills[1]], players,
  };
}

function parseScore(raw: unknown): Score | null {
  if (!isObject(raw) || !Array.isArray(raw.took) || raw.took.length > CONFIG.room.maxPlayers) return null;
  const { kills, outs, points, shots, hits, heads, damage } = raw;
  if (!isCount(kills) || !isCount(outs) || !isCount(points) || !isCount(shots) || !isCount(hits) || !isCount(heads) || !isCount(damage)) return null;
  const took: Score['took'] = [];
  for (const pair of raw.took as unknown[]) {
    if (!Array.isArray(pair) || !isCount(pair[0]) || !isCount(pair[1])) return null;
    took.push([pair[0], pair[1]]);
  }
  return { kills, outs, points, shots, hits, heads, damage, took };
}

function parseSense(raw: unknown): Sense | null {
  if (!isObject(raw) || !Array.isArray(raw.sees) || raw.sees.length > CONFIG.recognition.maxSees || !within(raw.halfFov, 0, 1.6)) return null;
  if (raw.yaw !== null && !within(raw.yaw, -10, 10)) return null;
  if ((raw.north !== null && !within(raw.north, -10, 10)) || !isCount(raw.zero)) return null;
  if (raw.walking !== null && !within(raw.walking, 0, 1)) return null;
  const sees: Glimpse[] = [];
  for (const s of raw.sees as unknown[]) {
    if (!isObject(s) || !within(s.bearing, -20, 20) || !within(s.range, 0.01, 1000)) return null;
    if (s.id !== undefined && !isCount(s.id)) return null;
    sees.push({ bearing: s.bearing, range: s.range, ...(s.id !== undefined && { id: s.id }) });
  }
  return { yaw: raw.yaw, north: raw.north, zero: raw.zero, halfFov: raw.halfFov, walking: raw.walking, sees };
}

function parseEvent(raw: unknown): MatchEvent | null {
  if (!isObject(raw) || !isCount(raw.by)) return null;
  if (raw.type === 'rejected') return isCount(raw.ammo) && raw.ammo <= LARGEST_MAGAZINE ? { type: 'rejected', by: raw.by, ammo: raw.ammo } : null;
  if (raw.type === 'healed') return isCount(raw.amount) ? { type: 'healed', by: raw.by, amount: raw.amount } : null;
  if (raw.type === 'skill') return isSkill(raw.skill) ? { type: 'skill', by: raw.by, skill: raw.skill } : null;
  if (raw.type === 'blocked') return isCount(raw.target) ? { type: 'blocked', by: raw.by, target: raw.target } : null;
  if (raw.type !== 'shot' || !isCount(raw.target) || !isZone(raw.zone) || !isCount(raw.damage) || !isCount(raw.hp) || !isCount(raw.agoMs) || !isCount(raw.points)) return null;
  return { type: 'shot', by: raw.by, target: raw.target, zone: raw.zone, damage: raw.damage, hp: raw.hp, agoMs: raw.agoMs, points: raw.points };
}
