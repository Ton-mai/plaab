import type { GunId } from '../core/guns';
import type { ReloadCue } from '../gun/model';

/** เสียงที่ทุกปืนใช้ร่วมกัน */
export type SharedSound = 'dry' | 'brass' | 'hull' | 'hit' | 'helmet' | 'hurt' | 'explode';

/** จำนวนเสียงยิงที่สลับกันต่อกระบอก */
export const TAKES = 3;
/** เสียงชิ้นส่วนและแรงกระแทกทุกไฟล์กระทบกันตรงวินาทีนี้ ก่อนหน้าเป็นเสียงเสียดสี */
export const LEAD = 0.06;

const SHARED: readonly SharedSound[] = ['dry', 'brass', 'hull', 'hit', 'helmet', 'hurt', 'explode'];
const MAGAZINE: readonly ReloadCue[] = ['out', 'in', 'rack', 'charge'];

const urls = import.meta.glob<string>('./sounds/*.wav', { eager: true, query: '?url', import: 'default' });

export const urlOf = (name: string): string | undefined => urls[`./sounds/${name}.wav`];

export const shotName = (gun: GunId, take: number): string => `${gun}-${take + 1}`;

/** ปืนเลเซอร์ไม่มีของจริงให้อัด ยืมเสียงชิ้นส่วนของปืนกลมือ */
export const partName = (gun: GunId, cue: ReloadCue): string => `${gun === 'laser' ? 'smg' : gun}-${cue}`;

/** ทุกไฟล์ที่ต้องมีก่อนเริ่มเล่นปืนกระบอกนี้ */
export function needed(gun: GunId): string[] {
  const cues: readonly ReloadCue[] = gun === 'shotgun' ? ['shell', 'rack', 'charge'] : MAGAZINE;
  return [...Array.from({ length: TAKES }, (_, take) => shotName(gun, take)), ...cues.map((cue) => partName(gun, cue)), ...SHARED];
}
