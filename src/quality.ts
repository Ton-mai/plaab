import { CONFIG } from './config';
import type { Lever, Relief } from './core/governor';

const { tiers } = CONFIG.graphics;
const { rests } = CONFIG.pacing;

export interface Device {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  userAgent: string;
  /** ด้านสั้นของจอ (CSS pixel) */
  screenWidth?: number;
}

/** เครื่องเล็กเริ่มจากขั้นกลาง จะได้ไม่ต้องกระตุกก่อนค่อยลด iPhone ไม่บอกแรมหรือรุ่น แต่ดูจากขนาดจอได้ว่าเป็นรุ่น 11 หรือเก่ากว่า */
export function firstTier({ deviceMemory = Infinity, hardwareConcurrency = Infinity, userAgent, screenWidth }: Device): number {
  const { smallMemoryGb, fewCores, newIphoneWidth, oldIphoneWidth } = CONFIG.graphics;
  if (/iPhone|iPod/.test(userAgent)) return screenWidth !== undefined && (screenWidth < newIphoneWidth || screenWidth === oldIphoneWidth) ? 1 : 0;
  return /Android/.test(userAgent) && (deviceMemory <= smallMemoryGb || hardwareConcurrency <= fewCores) ? 1 : 0;
}

interface Pace {
  tier: number;
  rest: number;
}

const KEY = 'plaab.pace';

/** ขั้นที่ลื่นจากครั้งก่อน ใช้ต่อถ้ายังไม่นานเกินไป เครื่องอาจช้าเพราะร้อนแค่วันนั้น */
export function recallPace(raw: string | null, now: number): Pace | null {
  try {
    const { tier, rest, at } = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    const step = (value: unknown, count: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < count;
    if (!step(tier, tiers.length) || !step(rest, rests.length) || typeof at !== 'number') return null;
    return at <= now && now - at < CONFIG.graphics.rememberMs ? { tier, rest } : null;
  } catch {
    return null;
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // โหมดส่วนตัวบางแบบปิด localStorage
  }
}

const thisDevice = (): Device => {
  const { userAgent, deviceMemory, hardwareConcurrency } = navigator as Navigator & { deviceMemory?: number };
  const device: Device = { userAgent, hardwareConcurrency };
  if (deviceMemory !== undefined) device.deviceMemory = deviceMemory;
  if (typeof screen !== 'undefined') device.screenWidth = Math.min(screen.width, screen.height);
  return device;
};

/** ความละเอียดของปืน โดรน และเอฟเฟกต์ กับจังหวะพักของตัวตรวจจับ ใช้ร่วมกันทั้งแอป ไม่เกี่ยวกับความชัดของกล้อง */
class Quality {
  private pace: Pace = recallPace(read(), Date.now()) ?? { tier: firstTier(thisDevice()), rest: 0 };

  /** อะไรยังลดได้อีก */
  get can(): Record<Lever, boolean> {
    return { graphics: this.pace.tier < tiers.length - 1, detector: this.pace.rest < rests.length - 1 };
  }

  apply(relief: Exclude<Relief, 'camera-down'>): void {
    const [key, count] = relief.startsWith('graphics') ? (['tier', tiers.length] as const) : (['rest', rests.length] as const);
    const step = this.pace[key] + (relief.endsWith('down') ? 1 : -1);
    this.pace[key] = Math.min(count - 1, Math.max(0, step));
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...this.pace, at: Date.now() }));
    } catch {
      // จำไม่ได้ก็เล่นต่อได้
    }
  }

  /** พิกเซลจริงต่อหนึ่งพิกเซลบนหน้าเว็บ */
  get ratio(): number {
    return Math.min(window.devicePixelRatio || 1, tiers[this.pace.tier]!.ratio);
  }

  /** ควันและประกายกี่ส่วนของเต็ม 0-1 */
  get detail(): number {
    return tiers[this.pace.tier]!.detail;
  }

  get shadowSize(): number {
    return tiers[this.pace.tier]!.shadow;
  }

  /** ตัวตรวจจับเว้นนานกว่าปกติกี่เท่า */
  get rest(): number {
    return rests[this.pace.rest]!;
  }

  /** ขั้นที่ใช้อยู่ แสดงในหน้าพัก */
  get summary(): string {
    return `ขั้น ${this.pace.tier + 1}-${this.pace.rest + 1}`;
  }
}

export const quality = new Quality();
