import { CONFIG } from '../config';

/** สิ่งที่ควรทำเพื่อให้จอลื่น */
export type Relief = 'graphics-down' | 'graphics-up' | 'camera-down';

/**
 * ดูความลื่นของจอทีละช่วง ลดภาพปืนกับเอฟเฟกต์ก่อน เพราะแทบไม่เห็นความต่าง
 * ถ้าลดแล้วไม่ลื่นขึ้นแปลว่าช้าเพราะเรื่องอื่น เช่น โหมดประหยัดแบตที่ล็อกจอไว้ 30 ภาพต่อวินาที จึงคืนภาพให้ แล้วค่อยลดกล้อง
 */
export class Governor {
  private total = 0;
  private frames = 0;
  /** ช่วงแรกหลังเริ่มหรือกลับมาเล่นยังไม่นับ เครื่องกำลังเตรียมของ */
  private settling = true;
  /** ความช้าก่อนลดภาพครั้งล่าสุด รอดูผล */
  private before: number | null = null;
  private helpless = false;

  /** จอหยุดไปหรือเพิ่งเริ่มใหม่ */
  reset(): void {
    this.total = this.frames = 0;
    this.settling = true;
  }

  /** เรียกทุกเฟรม canLower คือภาพยังลดได้อีก */
  update(delta: number, canLower: boolean): Relief | null {
    const { watchMs, hiccupMs, smoothMs, worthIt } = CONFIG.graphics;
    // หยุดยาวครั้งเดียวไม่ใช่เครื่องช้า
    if (delta <= 0 || delta > hiccupMs) return null;
    this.total += delta;
    this.frames += 1;
    if (this.total < watchMs) return null;
    const average = this.total / this.frames;
    const { settling, before } = this;
    this.total = this.frames = 0;
    this.settling = false;
    if (settling) return null;

    if (before !== null) {
      this.before = null;
      if (average > before * worthIt) {
        this.helpless = true;
        this.settling = true;
        return 'graphics-up';
      }
    }
    if (average <= smoothMs) return null;
    if (canLower && !this.helpless) {
      this.before = average;
      this.settling = true;
      return 'graphics-down';
    }
    if (average <= CONFIG.pacing.slowFrameMs) return null;
    this.settling = true;
    return 'camera-down';
  }
}
