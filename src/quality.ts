import { CONFIG } from './config';

const { tiers } = CONFIG.graphics;

/** เครื่องเล็กเริ่มจากขั้นกลาง จะได้ไม่ต้องกระตุกก่อนค่อยลด iPhone ไม่บอกแรมและแรงพออยู่แล้ว */
export function firstTier(device: { deviceMemory?: number; hardwareConcurrency?: number; userAgent: string }): number {
  if (!/Android/.test(device.userAgent)) return 0;
  const { smallMemoryGb, fewCores } = CONFIG.graphics;
  return (device.deviceMemory ?? Infinity) <= smallMemoryGb || (device.hardwareConcurrency ?? Infinity) <= fewCores ? 1 : 0;
}

/** ความละเอียดของปืน โดรน และเอฟเฟกต์ ใช้ร่วมกันทั้งแอป จำไว้จนปิดเกม ไม่เกี่ยวกับความชัดของกล้อง */
class Quality {
  private tier = firstTier(navigator);

  get canLower(): boolean {
    return this.tier < tiers.length - 1;
  }

  lower(): void {
    if (this.canLower) this.tier += 1;
  }

  raise(): void {
    this.tier = Math.max(0, this.tier - 1);
  }

  /** พิกเซลจริงต่อหนึ่งพิกเซลบนหน้าเว็บ */
  get ratio(): number {
    return Math.min(window.devicePixelRatio || 1, tiers[this.tier]!.ratio);
  }

  /** ควันและประกายกี่ส่วนของเต็ม 0-1 */
  get detail(): number {
    return tiers[this.tier]!.detail;
  }

  get shadowSize(): number {
    return tiers[this.tier]!.shadow;
  }
}

export const quality = new Quality();
