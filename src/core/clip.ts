/** ส่วนคำนวณของการอัดคลิป ไม่แตะเบราว์เซอร์ */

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
