import { CONFIG } from '../config';
import type { Skin } from '../settings';
import type { Score } from './rules';
import type { WaveResult } from './waves';

/** สถิติของผู้เล่นคนนี้ เก็บในเครื่องเท่านั้น */
export interface Career {
  xp: number;
  /** ในห้อง */
  rounds: number;
  wins: number;
  kills: number;
  outs: number;
  /** ทุกโหมดที่ได้ค่าประสบการณ์ */
  shots: number;
  hits: number;
  heads: number;
  damage: number;
  /** โดรนบุก */
  runs: number;
  bestScore: number;
  bestWave: number;
  drones: number;
}

export const NEW_CAREER: Career = {
  xp: 0, rounds: 0, wins: 0, kills: 0, outs: 0, shots: 0, hits: 0, heads: 0, damage: 0, runs: 0, bestScore: 0, bestWave: 0, drones: 0,
};

const { career: C } = CONFIG;

/** ข้อมูลเสียหรือถูกแก้ ช่องนั้นเริ่มที่ศูนย์ */
export function parseCareer(raw: string | null): Career {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value === 'object' && value !== null) saved = value as Record<string, unknown>;
  } catch {
    // อ่านไม่ออก เริ่มใหม่
  }
  const count = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0);
  return Object.fromEntries(Object.keys(NEW_CAREER).map((key) => [key, count(saved[key])])) as unknown as Career;
}

export interface Level {
  level: number;
  rank: string;
  /** ได้มาแล้วกี่แต้มจากที่ต้องใช้ในเลเวลนี้ เลเวลสูงสุดเท่ากันพอดี */
  into: number;
  need: number;
}

export function levelOf(xp: number): Level {
  let level = 1;
  let into = xp;
  const step = (n: number) => Math.min(C.cap, C.base + C.grow * (n - 1));
  while (level < C.maxLevel && into >= step(level)) into -= step(level++);
  const need = step(level);
  return { level, rank: rankOf(level), into: level === C.maxLevel ? need : into, need };
}

export const rankOf = (level: number): string => C.ranks.findLast(([from]) => level >= from)![1];

/** ต้องถึงเลเวลไหนจึงใช้สีนี้ได้ */
export const skinLevel = (skin: Skin): number => (C.skins as Partial<Record<Skin, number>>)[skin] ?? 1;

/** สีที่ได้ใหม่ระหว่างสองเลเวลนี้ */
export const newSkins = (before: number, after: number): Skin[] =>
  (Object.keys(C.skins) as Skin[]).filter((skin) => skinLevel(skin) > before && skinLevel(skin) <= after);

export function addRound(career: Career, score: Score, won: boolean): Career {
  const { xp } = C;
  const { kills, outs, damage, shots, hits, heads } = score;
  // เปิดห้องทิ้งไว้โดยไม่ยิงเลย ไม่ได้ค่าประสบการณ์
  const gain = shots === 0 ? 0 : Math.round(xp.played + (won ? xp.win : 0) + kills * xp.kill + heads * xp.head + damage * xp.perDamage);
  return {
    ...career,
    xp: career.xp + gain,
    rounds: career.rounds + 1,
    wins: career.wins + Number(won),
    kills: career.kills + kills,
    outs: career.outs + outs,
    ...addShots(career, { shots, hits, heads, damage }),
  };
}

export function addWaves(career: Career, result: WaveResult): Career {
  const { score, waves, downed } = result;
  return {
    ...career,
    xp: career.xp + Math.round(score / C.xp.waveScore),
    runs: career.runs + 1,
    bestScore: Math.max(career.bestScore, score),
    bestWave: Math.max(career.bestWave, waves),
    drones: career.drones + downed,
    ...addShots(career, result),
  };
}

const addShots = (career: Career, { shots, hits, heads, damage }: Pick<Career, 'shots' | 'hits' | 'heads' | 'damage'>) => ({
  shots: career.shots + shots,
  hits: career.hits + hits,
  heads: career.heads + heads,
  damage: career.damage + damage,
});

/** เป็นเปอร์เซ็นต์ ยังไม่มีข้อมูลคืนขีด */
export const share = (part: number, whole: number): string => (whole ? `${Math.round((part / whole) * 100)}%` : '-');
