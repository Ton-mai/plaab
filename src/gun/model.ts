import type * as THREE from 'three';
import type { Flash } from './flash';
import type { Keys } from './motion';
import type { SkinColors } from './skins';

/** ตำแหน่งและมุมของปืน มุมเป็นเรเดียน */
export interface Placement {
  at: readonly [x: number, y: number, z: number];
  pitch: number;
  yaw: number;
  roll: number;
  scale: number;
}

/** มือบนปืน */
export interface Hand {
  group: THREE.Group;
  /** ขยับจากท่าปกติ x y z pitch yaw roll แขนชี้ไปหาศอกเอง gunRoll คือปืนเอียงอยู่เท่าไร ศอกไม่เอียงตาม */
  pose(offset: readonly number[], gunRoll?: number): void;
}

/** จุดที่ปลอกกระสุนกระเด็นออก และหน้าตาปลอก */
export interface Port {
  at: readonly [x: number, y: number, z: number];
  length: number;
  radius: number;
  color: string;
}

/** เสียงระหว่างรีโหลด */
export type ReloadCue = 'out' | 'in' | 'shell' | 'rack' | 'charge';

/** ท่ารีโหลด ทุกค่าเป็นระยะขยับจากท่าปกติ เวลาเป็นสัดส่วนของเวลารีโหลด */
export interface ReloadMotion {
  /** x y z pitch yaw roll ของทั้งกระบอก ในมุมมองผู้เล่น */
  gun: Keys;
  /** x y z pitch ของซองกระสุน และ 1 คือมองเห็น 0 คือซ่อน */
  mag: Keys;
  /** x y z pitch yaw roll ของมือซ้าย */
  hand: Keys;
  /** ระยะดึงลูกเลื่อน 0-1 */
  action: Keys;
  /** ท่าช่วง from-to เล่นซ้ำตามจำนวนนัดที่ขาดไปจนถึงเวลา until (ลูกซอง) */
  loop?: readonly [from: number, to: number, until: number];
  cues: readonly (readonly [at: number, cue: ReloadCue])[];
}

/**
 * ปืนหนึ่งกระบอก สร้างจากโค้ดทั้งหมด ออกแบบเองตามสัดส่วนของปืนจริงแต่ละประเภท
 * แกน: ปากกระบอกชี้ +X ด้านบน +Y ด้านซ้ายของคนถือ -Z หน่วยคือสิบเซนติเมตร
 */
export interface GunModel {
  root: THREE.Group;
  muzzle: THREE.Object3D;
  /** พานท้าย ซ่อนตอนถือ เพราะอยู่หลังกล้อง */
  stock: THREE.Group;
  flash: Flash;
  /** ซองกระสุน หรือลูกกระสุนที่มือถือมาใส่ */
  mag: THREE.Group;
  /** ชิ้นที่ชักถอยหลัง: สไลด์ ลูกเลื่อน หรือกระโจมมือ */
  action: THREE.Group;
  /** มือซ้ายขยับตามท่ารีโหลด มือขวากำด้ามอยู่กับที่ ซ่อนทั้งคู่ตอนโชว์ */
  left: Hand;
  right: Hand;
  /** มือซ้ายจับชิ้น action อยู่ จึงเลื่อนตามเมื่อชัก */
  pumped: boolean;
  /** ช่องคัดปลอก null คือไม่มีปลอก */
  port: Port | null;
  hip: Placement;
  aimed: Placement;
  /** ระยะที่ชิ้น action ถอยได้ */
  travel: readonly [x: number, y: number, z: number];
  /** ระยะถอยของ action หลังยิงไปแล้วกี่มิลลิวินาที 0-1 */
  cycle(sinceShotMs: number): number;
  /** กระสุนหมดแล้วสไลด์ค้างหลัง */
  locksOpen: boolean;
  reload: ReloadMotion;
  setSkin(colors: SkinColors): void;
  setCharge(lit: number, magazine: number): void;
}
