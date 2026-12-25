import type { Game } from './game';
import type { Overlay } from './ui/overlay';

/** ผลของการยิงหนึ่งนัด */
export interface ShotOutcome {
  /** ว่างคือยังไม่รู้ผล จะส่งมาทาง Game.report ทีหลัง */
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
  /** โหมดนี้ใช้ตัวตรวจจับคน ซึ่งแย่งการ์ดจอกับจอ */
  readonly watches?: boolean;
  /** ผลที่รู้ทีหลังแจ้งผ่าน Game.report */
  attach?(game: Game): void;
  /** เริ่มหรือเล่นต่อหลังพัก */
  start(now: number): void;
  stop(): void;
  update(now: number, delta: number, zoom: number, aiming: boolean): void;
  /** เป้ากลางจอทับอะไรอยู่ */
  aimedAt(now: number): 'head' | 'body' | null;
  shoot(now: number): ShotOutcome;
  /** ตอนนี้ยิงไม่ได้เพราะอะไร ว่างคือยิงได้ */
  hold?(now: number): string;
  /** ผู้เล่นเริ่มรีโหลด */
  reloaded?(): void;
  draw(now: number, overlay: Overlay, debug: boolean): void;
  /** ข้อความค้างด้านบน ว่างคือไม่มี */
  notice(now: number): string;
  /** สรุปกล้องและตัวตรวจจับหนึ่งบรรทัด แสดงในหน้าพัก */
  status?(now: number): string;
  debugLines(now: number): string[];
}
