import { CONFIG } from '../config';

export type Team = 0 | 1;

/** กติกาที่เจ้าของห้องเลือกในห้องรอ */
export interface Rules {
  /** เล่นกี่นาที 0 คือเล่นจนเหลือคนหรือทีมสุดท้าย ออกแล้วไม่ได้เกิดใหม่ */
  minutes: number;
  teams: boolean;
}

/** สถิติของคนหนึ่งในรอบนี้ */
export interface Score {
  /** เก็บคนอื่นได้กี่ครั้ง และโดนเก็บกี่ครั้ง */
  kills: number;
  outs: number;
  shots: number;
  hits: number;
  heads: number;
  damage: number;
  /** เก็บใครไปกี่ครั้ง: id กับจำนวน */
  took: [id: number, count: number][];
}

export const newScore = (): Score => ({ kills: 0, outs: 0, shots: 0, hits: 0, heads: 0, damage: 0, took: [] });

export const DEFAULT_RULES: Rules = { minutes: CONFIG.room.minutes[1], teams: false };

export const isMinutes = (v: unknown): v is number => (CONFIG.room.minutes as readonly unknown[]).includes(v);

type Entrant = { id: number; team: Team; score: Score };

/** ฝั่งเดียวกันยิงกันไม่เข้า เล่นเดี่ยวทุกคนเป็นฝั่งของตัวเอง */
export const sideOf = (p: Pick<Entrant, 'id' | 'team'>, rules: Rules): number => (rules.teams ? -1 - p.team : p.id);

/** เรียงคนเก่งสุดก่อน: เก็บได้มากกว่า เท่ากันดูดาเมจรวม */
export const byScore = (a: { score: Score }, b: { score: Score }): number => b.score.kills - a.score.kills || b.score.damage - a.score.damage;

/** ฝั่งที่ชนะเมื่อหมดเวลา null คือเสมอกันทั้งแต้มและดาเมจ */
export function leader(players: readonly Entrant[], rules: Rules): number | null {
  const totals = new Map<number, { score: Score }>();
  for (const p of players) {
    const side = sideOf(p, rules);
    const total = totals.get(side) ?? { score: newScore() };
    total.score.kills += p.score.kills;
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
