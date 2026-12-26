/** ส่วนคำนวณของการอัดคลิป ไม่แตะเบราว์เซอร์ */
import { CONFIG } from '../config';

/** ภาพที่ลงคลิป: camera ภาพกล้องเปลี่ยน same ภาพกล้องเดิม ขยับแค่ปืนกับป้าย */
export type ClipDraw = 'camera' | 'same';

/**
 * เมื่อไรควรเก็บภาพถัดไปลงคลิป เก็บตามกล้อง ภาพจากกล้องหนึ่งภาพลงคลิปหนึ่งครั้ง
 * ถ้าเก็บตามนาฬิกาของตัวเอง สองจังหวะจะเลื่อนมาทับกันเป็นช่วง ๆ บางภาพลงซ้ำ บางภาพหาย เห็นเป็นกระตุกตอนหันกล้อง
 */
export class ClipPace {
  private readonly step = 1000 / CONFIG.clip.fps;
  private drawnAt = -Infinity;
  /** ภาพกล้องภาพล่าสุดลงคลิปเมื่อไร */
  private keptAt = -Infinity;
  private dueAt = -Infinity;
  private cameraAt = -Infinity;
  /** กล้องส่งภาพห่างกันเท่าไรโดยเฉลี่ย ในที่มืดกล้องช้าลงเอง */
  private cameraStep = this.step;
  /** มีภาพจากกล้องที่ยังไม่ได้ลงคลิป */
  private fresh = false;

  /** กล้องมีภาพใหม่ */
  camera(now: number): void {
    const gap = now - this.cameraAt;
    if (gap < CONFIG.clip.cameraLostMs) this.cameraStep += (gap - this.cameraStep) * 0.15;
    this.cameraAt = now;
    this.fresh = true;
  }

  /** ถามทุกครั้งที่จอวาด คืน null ถ้ายังไม่ต้องเก็บ */
  next(now: number): ClipDraw | null {
    const { step, cameraStep } = this;
    // เบราว์เซอร์ไม่บอกจังหวะกล้อง หรือกล้องค้าง ใช้นาฬิกาแทน เผื่อไว้เล็กน้อย จอ 60 ภาพต่อวินาทีจะได้ลงทุกสองเฟรมพอดี
    if (now - this.cameraAt >= CONFIG.clip.cameraLostMs) return now < this.dueAt - 5 ? null : this.drawn(now, 'camera');
    // กล้องที่เร็วกว่าคลิปเก็บภาพเว้นภาพ
    if (this.fresh) return now - this.keptAt < (cameraStep < step * 0.75 ? step - 5 : step * 0.6) ? null : this.drawn(now, 'camera');
    // กล้องช้าแทรกตรงกลางให้ปืนยังลื่น แต่ไม่แทรกตอนภาพถัดไปของกล้องใกล้มา เพราะจะเบียดให้ภาพนั้นลงช้า
    const phase = (now - this.cameraAt) / cameraStep;
    if (now - this.drawnAt < (cameraStep > step * 1.35 ? cameraStep / 2 - 5 : cameraStep * 1.6) || (phase > 0.8 && phase < 1.5)) return null;
    return this.drawn(now, 'same');
  }

  private drawn(now: number, what: ClipDraw): ClipDraw {
    this.dueAt = Math.min(Math.max(now, this.dueAt + this.step), now + this.step);
    this.drawnAt = now;
    if (what === 'camera') this.keptAt = now;
    this.fresh = false;
    return what;
  }
}

/** MP4 (H.264 + AAC) เปิดได้ทุกเครื่องและทุกแอปแชต ที่เหลือเผื่อเบราว์เซอร์ที่ทำ MP4 ไม่ได้ */
const FORMATS = [
  'video/mp4;codecs=avc1.4D0028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
] as const;

/** รูปแบบแรกที่เครื่องอัดได้ คืน null ถ้าไม่มีเลย */
export const pickFormat = (supports: (type: string) => boolean): string | null => FORMATS.find(supports) ?? null;

/** ขนาดคลิปตามสัดส่วนจอ ด้านยาวไม่เกิน longest และเป็นเลขคู่เพราะตัวเข้ารหัสวิดีโอต้องการ */
export function clipSize(width: number, height: number, longest: number): { width: number; height: number } {
  const scale = longest / Math.max(width, height, 1);
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** วิดีโอที่เต็มกรอบพอดี (object-fit: cover) แล้วซูมจากกลางกรอบ */
export function coverBox(
  source: { width: number; height: number },
  frame: { width: number; height: number },
  zoom: number,
): { x: number; y: number; width: number; height: number } {
  const scale = Math.max(frame.width / source.width, frame.height / source.height) * zoom;
  const [width, height] = [source.width * scale, source.height * scale];
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height };
}

/** 75000 เป็น 1:15 */
export function minutes(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** real-war-20261225-090705.mp4 */
export function clipName(at: Date, type: string): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  return `real-war-${day}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
}
