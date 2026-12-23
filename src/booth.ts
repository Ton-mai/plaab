import type { Overlay } from './ui/overlay';

/** ผลของการยิงหนึ่งนัด */
export interface ShotOutcome {
  /** ว่างคือยังไม่รู้ผล รอเจ้าของห้องตัดสิน แล้วส่งมาทาง Game.report */
  text: string;
  tone: 'plain' | 'good';
  /** ตัวเลขดาเมจ มีเฉพาะตอนโดน */
  damage?: { amount: number; zone: 'head' | 'body' };
  sound?: 'bodyHit' | 'headHit' | 'knockOut' | 'droneDown';
  /** คำอธิบายในแผงดีบัก */
  log: string;
}

/** เป้าของแต่ละโหมด: คนจริงหรือโดรน ส่วนปืน ปุ่ม และจังหวะเกมอยู่ใน Game */
export interface Booth {
  /** เริ่มหรือเล่นต่อหลังพัก */
  start(now: number): void;
  stop(): void;
  update(now: number, delta: number, zoom: number, aiming: boolean): void;
  /** เป้ากลางจอทับอะไรอยู่ */
  aimedAt(now: number): 'head' | 'body' | null;
  shoot(now: number): ShotOutcome;
  /** ปุ่มยิงกำลังทำหน้าที่อื่น คืน true ถ้ารับการกดนี้ไปแล้ว */
  press?(now: number): boolean;
  /** ตอนนี้ยิงไม่ได้เพราะอะไร ว่างคือยิงได้ */
  hold?(now: number): string;
  /** ผู้เล่นเริ่มรีโหลด */
  reloaded?(): void;
  draw(now: number, overlay: Overlay, debug: boolean): void;
  /** ข้อความค้างด้านบน ว่างคือไม่มี */
  notice(now: number): string;
  debugLines(now: number): string[];
}
