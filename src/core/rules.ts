import { CONFIG } from '../config';

export type Team = 0 | 1;

/**
 * classic: เลือกปืนเอง เก็บหนึ่งได้หนึ่ง
 * ladder: ไต่ปืน เก็บได้แล้วเปลี่ยนกระบอก ครบก่อนชนะ
 * bounty: คนแต้มนำมีค่าหัว
 */
export type Mode = 'classic' | 'ladder' | 'bounty';
export const MODES: readonly Mode[] = ['classic', 'ladder', 'bounty'];

/** กติกาที่เจ้าของห้องเลือกในห้องรอ */
export interface Rules {
  mode: Mode;
  /** เล่นกี่นาที 0 คือเล่นจนเหลือคนหรือทีมสุดท้าย ออกแล้วไม่ได้เกิดใหม่ */
  minutes: number;
  teams: boolean;
}

/** สถิติของคนหนึ่งในรอบนี้ */
export interface Score {
  /** เก็บคนอื่นได้กี่ครั้ง และโดนเก็บกี่ครั้ง */
  kills: number;
  outs: number;
  /** แต้มที่ใช้ตัดสิน เท่ากับจำนวนที่เก็บได้ บวกค่าหัว */
  points: number;
  shots: number;
  hits: number;
  heads: number;
  damage: number;
  /** เก็บใครไปกี่ครั้ง: id กับจำนวน */
  took: [id: number, count: number][];
}

export const newScore = (): Score => ({ kills: 0, outs: 0, points: 0, shots: 0, hits: 0, heads: 0, damage: 0, took: [] });

export const DEFAULT_RULES: Rules = { mode: 'classic', minutes: CONFIG.room.minutes[1], teams: false };

export const isMinutes = (v: unknown): v is number => (CONFIG.room.minutes as readonly unknown[]).includes(v);
export const isMode = (v: unknown): v is Mode => MODES.includes(v as Mode);

/** ไต่ปืนต้องเล่นเดี่ยว และทั้งไต่ปืนกับล่าค่าหัวต้องเกิดใหม่ได้ จึงต้องจับเวลา */
export function tidyRules({ mode, minutes, teams }: Rules): Rules {
  const [, short, long] = CONFIG.room.minutes;
  if (mode === 'ladder') return { mode, minutes: minutes || long, teams: false };
  return { mode, minutes: mode === 'bounty' ? minutes || short : minutes, teams };
}

/** คนที่มีค่าหัวคือคนที่แต้มนำอยู่คนเดียว ถ้ามีคนไล่ทันพอดี ค่าหัวยังอยู่ที่คนเดิม */
export function wantedOf(players: readonly Pick<Entrant, 'id' | 'score'>[], before: number | null): number | null {
  const top = Math.max(0, ...players.map((p) => p.score.points));
  const leading = top > 0 ? players.filter((p) => p.score.points === top) : [];
  if (leading.some((p) => p.id === before)) return before;
  return leading.length === 1 ? leading[0]!.id : null;
}

type Entrant = { id: number; team: Team; score: Score };

/** ฝั่งเดียวกันยิงกันไม่เข้า เล่นเดี่ยวทุกคนเป็นฝั่งของตัวเอง */
export const sideOf = (p: Pick<Entrant, 'id' | 'team'>, rules: Rules): number => (rules.teams ? -1 - p.team : p.id);

/** เรียงคนเก่งสุดก่อน: แต้มมากกว่า เท่ากันดูดาเมจรวม */
export const byScore = (a: { score: Score }, b: { score: Score }): number => b.score.points - a.score.points || b.score.damage - a.score.damage;

/** ฝั่งที่ชนะเมื่อหมดเวลา null คือเสมอกันทั้งแต้มและดาเมจ */
export function leader(players: readonly Entrant[], rules: Rules): number | null {
  const totals = new Map<number, { score: Score }>();
  for (const p of players) {
    const side = sideOf(p, rules);
    const total = totals.get(side) ?? { score: newScore() };
    total.score.points += p.score.points;
    total.score.damage += p.score.damage;
    totals.set(side, total);
  }
  const [first, second] = [...totals].sort((a, b) => byScore(a[1], b[1]));
  if (!first || (second && byScore(first[1], second[1]) === 0)) return null;
  return first[0];
}

/** ทีมที่คนน้อยกว่า ใช้ตอนมีคนเข้าใหม่ */
export function smallerTeam(players: readonly { team: Team }[]): Team {
  const orange = players.filter((p) => p.team === 0).length;
  return orange * 2 > players.length ? 1 : 0;
}
