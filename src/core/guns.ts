import { CONFIG } from '../config';

export type GunId = keyof typeof CONFIG.guns;

export interface GunSpec {
  name: string;
  magazine: number;
  cooldownMs: number;
  reloadMs: number;
  body: number;
  head: number;
  auto: boolean;
  zoom: number;
  assist: number;
  kick: number;
}

export const GUNS: Readonly<Record<GunId, GunSpec>> = CONFIG.guns;
export const GUN_IDS = Object.keys(CONFIG.guns) as GunId[];
export const LARGEST_MAGAZINE = Math.max(...GUN_IDS.map((id) => GUNS[id].magazine));

export const isGun = (value: unknown): value is GunId => typeof value === 'string' && Object.hasOwn(CONFIG.guns, value);
