import { CONFIG } from '../config';

/**
 * คุมความถี่การตรวจจับ
 * - ตรวจจับช้า: เว้นระยะเพิ่มให้ใช้เวลาไม่เกินสัดส่วน duty
 * - UI กระตุกมาก (GPU ถูกแย่ง): ผ่อนเพิ่มทีละนิด และค่อย ๆ คืนเมื่อหายกระตุก
 * - rest: ตัวคุมความลื่นสั่งให้พักนานขึ้น
 */
export class DetectionPacer {
  private infer: number | null = null;
  private frame: number | null = null;
  private backoff = 1;

  constructor(
    private readonly duty: number,
    private readonly rest: () => number = () => 1,
    private readonly cfg: typeof CONFIG.pacing = CONFIG.pacing,
  ) {}

  get inferMs(): number {
    return this.infer ?? 0;
  }

  get intervalMs(): number {
    const { minIntervalMs, maxIntervalMs } = this.cfg;
    const wanted = Math.max(minIntervalMs, this.inferMs / this.duty) * Math.max(this.backoff, this.rest());
    return Math.min(maxIntervalMs, wanted);
  }

  onInference(ms: number): void {
    this.infer = this.infer === null ? ms : this.infer * 0.8 + ms * 0.2;
  }

  onFrame(deltaMs: number): void {
    // ช่วงห่างยาวมากคือสลับแอปหรือพักหน้าจอ ไม่ใช่เครื่องช้า
    if (deltaMs > 1000) return;
    this.frame = this.frame === null ? deltaMs : this.frame * 0.9 + deltaMs * 0.1;
    this.backoff =
      this.frame > this.cfg.slowFrameMs
        ? Math.min(this.cfg.maxIntervalMs / this.cfg.minIntervalMs, this.backoff * 1.02)
        : Math.max(1, this.backoff * 0.995);
  }
}
