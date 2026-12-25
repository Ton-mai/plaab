import { CONFIG } from '../config';
import type { Job } from '../core/scanner';
import type { Delegate, EngineOptions, EngineResult } from './engine';
import type { FromWorker, ToWorker } from './protocol';

/** worker หนึ่งตัวที่พร้อมตรวจ ส่งได้ทีละเฟรม */
export class Link {
  /** พังหรือค้าง ใช้ต่อไม่ได้ */
  broken = false;
  private answered = false;
  private pending: { resolve: (r: EngineResult) => void; reject: (e: Error) => void } | null = null;

  constructor(
    private readonly worker: Worker,
    readonly delegate: Delegate,
  ) {
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'result') this.pending?.resolve(data);
      else if (data.type === 'frame-failed') this.fail(data.message);
    };
    worker.onerror = (event) => this.fail(event.message);
  }

  run(job: Job, bitmap: ImageBitmap): Promise<EngineResult> {
    const { timeoutMs, gpuTimeoutMs } = CONFIG.detector;
    return new Promise<EngineResult>((resolve, reject) => {
      const stop = countdown(this.answered && this.delegate === 'GPU' ? gpuTimeoutMs : timeoutMs, () => this.fail('ตัวตรวจจับไม่ตอบ'));
      const settle = () => {
        stop();
        this.pending = null;
      };
      this.pending = {
        resolve: (result) => {
          settle();
          this.answered = true;
          resolve(result);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      };
      this.worker.postMessage({ type: 'frame', job, bitmap } satisfies ToWorker, [bitmap]);
    });
  }

  close(): void {
    this.worker.terminate();
    this.fail('ปิดตัวตรวจจับแล้ว');
  }

  private fail(message: string): void {
    this.broken = true;
    this.pending?.reject(new Error(message));
  }
}

/** เปิด worker และรอจนพร้อม ถ้า GPU เตรียมตัวนานผิดปกติจะเปิด CPU มาแข่ง ใครพร้อมก่อนใช้ตัวนั้น */
export function openLink(options: EngineOptions): Promise<Link> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    let stop = () => {};
    let done = false;
    let running = 1;
    const win = (link: Link) => {
      if (done) return link.close();
      done = true;
      resolve(link);
    };
    const lose = (error: Error) => {
      if (--running === 0) reject(error);
    };
    const fail = (message: string) => {
      stop();
      worker.terminate();
      lose(new Error(message));
    };
    worker.onerror = (event) => fail(event.message || 'โหลด worker ไม่สำเร็จ');
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      stop();
      if (data.type === 'loaded' && data.delegate === 'GPU') {
        // GPU บางเครื่องค้างตั้งแต่เฟรมแรกโดยไม่แจ้งข้อผิดพลาด นับเวลาหลังโหลดโมเดลเสร็จ เน็ตช้าจะได้ไม่โดน
        stop = countdown(CONFIG.detector.timeoutMs, () => {
          console.warn('GPU ยังไม่ตอบ เปิด CPU มาแข่ง');
          running += 1;
          openLink({ ...options, delegate: 'CPU' }).then((link) => {
            if (!done) worker.terminate();
            win(link);
          }, lose);
        });
      } else if (data.type === 'ready') win(new Link(worker, data.delegate));
      else if (data.type === 'init-failed') fail(data.message);
    };
    worker.postMessage({ type: 'init', options } satisfies ToWorker);
  });
}

/** นับเป็นช่วงสั้น ๆ เวลาที่สลับไปแอปอื่นจะได้ไม่ถูกนับเป็นการค้าง คืนฟังก์ชันหยุดนับ */
function countdown(ms: number, onEnd: () => void): () => void {
  const step = 250;
  let left = ms;
  const timer = setInterval(() => {
    left -= step;
    if (left > 0) return;
    clearInterval(timer);
    onEnd();
  }, step);
  return () => clearInterval(timer);
}
