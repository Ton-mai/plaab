import { CONFIG } from '../config';

export type SkillId = keyof typeof CONFIG.skills.kinds;

export interface SkillSpec {
  name: string;
  /** บอกผลสั้น ๆ ตอนเลือก */
  about: string;
  /** ได้ผลนานเท่านี้ */
  ms: number;
}

export const SKILLS: Readonly<Record<SkillId, SkillSpec>> = CONFIG.skills.kinds;
export const SKILL_IDS = Object.keys(SKILLS) as SkillId[];
export const LONGEST_SKILL_MS = Math.max(...SKILL_IDS.map((id) => SKILLS[id].ms));

export const isSkill = (value: unknown): value is SkillId => typeof value === 'string' && Object.hasOwn(SKILLS, value);
