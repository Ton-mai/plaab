import { CONFIG } from '../config';

/** สกินปืน สีเรียบและลาย หน้าตาจริงอยู่ใน gun/skins.ts */
export const SKINS = {
  white: 'ขาว',
  black: 'ดำ',
  sand: 'ทราย',
  orange: 'ส้ม',
  camo: 'ลายพราง',
  steel: 'เหล็ก',
  carbon: 'คาร์บอน',
  night: 'เที่ยงคืน',
  tiger: 'ลายเสือ',
  arctic: 'พรางหิมะ',
  forest: 'พงไพร',
  circuit: 'วงจร',
  gold: 'ทอง',
  lava: 'ลาวา',
} as const;
export type Skin = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as Skin[];
export const isSkin = (value: unknown): value is Skin => typeof value === 'string' && Object.hasOwn(SKINS, value);

/** เอฟเฟกต์ยิง: ไฟปากกระบอก ทางกระสุน และจุดที่โดน หน้าตาจริงอยู่ใน fx/effects.ts */
export const EFFECTS = {
  spark: 'ประกายไฟ',
  flame: 'เพลิง',
  volt: 'สายฟ้า',
  frost: 'น้ำแข็ง',
  plasma: 'พลาสมา',
} as const;
export type EffectId = keyof typeof EFFECTS;
export const EFFECT_IDS = Object.keys(EFFECTS) as EffectId[];
export const isEffect = (value: unknown): value is EffectId => typeof value === 'string' && Object.hasOwn(EFFECTS, value);

/** ของแต่งปืนหนึ่งชิ้น */
export type Look = { kind: 'skin'; id: Skin } | { kind: 'effect'; id: EffectId };

/** ต้องถึงเลเวลไหนจึงใช้ได้ */
export function lookLevel({ kind, id }: Look): number {
  const { skins, effects } = CONFIG.career;
  return (kind === 'skin' ? (skins as Partial<Record<Skin, number>>)[id] : (effects as Partial<Record<EffectId, number>>)[id]) ?? 1;
}
export const lookName = ({ kind, id }: Look): string => (kind === 'skin' ? SKINS[id] : EFFECTS[id]);

/** ของที่ต้องปลดล็อกทั้งหมด เรียงตามเลเวล */
export const REWARDS: readonly Look[] = [...SKIN_IDS.map((id): Look => ({ kind: 'skin', id })), ...EFFECT_IDS.map((id): Look => ({ kind: 'effect', id }))]
  .filter((look) => lookLevel(look) > 1)
  .sort((a, b) => lookLevel(a) - lookLevel(b));
