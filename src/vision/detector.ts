import { CONFIG } from '../config';
import { Doubt } from '../core/doubt';
import type { Rect } from '../core/geometry';
import type { Plan } from '../core/scanner';
import { decodeBoxes } from '../core/tracker';
import { saveSettings, settings } from '../settings';
import { openLink, type Link } from './link';
import type { Delegate, EngineOptions, EngineResult } from './engine';

export interface DetectorInfo {
  thread: 'worker' | 'main';
  delegate: Delegate;
}

export interface Detector {
  readonly info: DetectorInfo;
  /** ส่งได้ทีละเฟรม ถ้าเฟรมก่อนยังไม่เสร็จจะต่อคิว */
  detect(video: HTMLVideoElement, plan: Plan): Promise<Detection>;
}

export interface Detection extends EngineResult, Pick<Plan, 'job'> {
  /** ส่วนของวิดีโอที่ถูกตรวจ ใช้แปลงพิกัดกลับ */
  region: Rect;
}

export interface DetectorPreferences {
  delegate?: Delegate | undefined;
  forceMainThread?: boolean;
}

/** ลองใช้ Web Worker ก่อน ถ้าเครื่องไม่รองรับให้รันบน main thread */
export async function createDetector(prefs: DetectorPreferences = {}): Promise<Detector> {
  const base = {
    wasmBase: new URL('mediapipe', document.baseURI).href,
    finderUrl: new URL('models/ssd_mobilenet_v2.tflite', document.baseURI).href,
    poserUrl: new URL('models/pose_landmarker_lite.task', document.baseURI).href,
    delegate: prefs.delegate,
  };
  const canUseWorker = typeof Worker !== 'undefined' && typeof createImageBitmap !== 'undefined';
  if (canUseWorker && !prefs.forceMainThread) {
    try {
      return await WorkerDetector.create({ ...base, useModule: true });
    } catch (error) {
      console.warn('ใช้ worker ไม่ได้ ถอยมารันบน main thread', error);
    }
  }
  return createMainThreadDetector({ ...base, useModule: false });
}

/** เบราว์เซอร์รุ่นไหนกับโมเดลตัวไหนที่พิสูจน์แล้ว เปลี่ยนโมเดลหาคนต้องพิสูจน์ใหม่ */
const PROVEN = `ssd ${navigator.userAgent}`;

class WorkerDetector implements Detector {
  /** ออกจากเกมแล้วเข้าใหม่เร็ว ๆ เฟรมค้างของเกมก่อนต้องจบก่อน */
  private last: Promise<unknown> = Promise.resolve();
  private readonly doubt = new Doubt();
  /** ตัวบน CPU เปิดเฉพาะตอนสงสัยว่า GPU เพี้ยน ทำงานแยก ตัวหลักไม่ต้องรอ */
  private witness: Link | null = null;
  private asking = false;
  /** เคยพิสูจน์แล้วว่า GPU ใช้ได้กับเบราว์เซอร์รุ่นนี้ ไม่ต้องสงสัยอีก */
  private canAsk = settings.gpuWorksOn !== PROVEN;
  /** พิสูจน์แล้วว่าดีกว่าตัวหลัก เริ่มใช้เฟรมถัดไป */
  private better: Link | null = null;

  private constructor(
    private link: Link,
    private readonly options: EngineOptions,
    readonly info: DetectorInfo,
  ) {}

  static async create(options: EngineOptions): Promise<WorkerDetector> {
    const link = await openLink(options);
    return new WorkerDetector(link, options, { thread: 'worker', delegate: link.delegate });
  }

  detect(video: HTMLVideoElement, plan: Plan): Promise<Detection> {
    const result = this.last.then(() => this.send(video, plan));
    this.last = result.catch(() => {});
    return result;
  }

  private async send(video: HTMLVideoElement, { job, region }: Plan): Promise<Detection> {
    // GPU ค้างหรือพังครั้งหนึ่งแล้วมักเป็นอีก ใช้ CPU ไปเลย
    if (this.better || this.link.broken) {
      this.link.close();
      this.link = this.better ?? (await openLink({ ...this.options, delegate: 'CPU' }));
      this.better = null;
      this.info.delegate = this.link.delegate;
    }
    const result = await this.link.run(job, await captureFrame(video, region));
    // ตัวดูท่าทางไม่เห็นใครเป็นเรื่องปกติ เช่น คนหันหลังอยู่ชิดจอ จึงเทียบเฉพาะตัวหาคน
    if (this.link.delegate === 'GPU' && job === 'find') this.check(video, sawSomeone(result));
    return { ...result, job, region };
  }

  /** GPU ไม่เห็นใครนาน ให้ CPU ดูภาพตอนนี้ด้วย ถ้า CPU เห็นคนซ้ำ ๆ เปลี่ยนไปใช้ CPU */
  private check(video: HTMLVideoElement, seen: boolean): void {
    // บอกทุกครั้งที่ GPU เห็นคน แม้ยังรอ CPU อยู่ คำตอบที่ค้างจะได้ไม่ถูกนับ
    if (seen) this.doubt.clear();
    else this.doubt.miss();
    if (!this.canAsk) return;
    if (this.doubt.over) {
      this.canAsk = false;
      saveSettings({ gpuWorksOn: PROVEN });
      if (!this.asking) this.dismiss();
    } else if (!seen && !this.asking && this.doubt.shouldAsk(performance.now())) void this.ask(video);
  }

  private async ask(video: HTMLVideoElement): Promise<void> {
    this.asking = true;
    try {
      this.witness ??= await openLink({ ...this.options, poserUrl: null, delegate: 'CPU' });
      const whole = { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight };
      if (!whole.width) return;
      const seen = sawSomeone(await this.witness.run('find', await captureFrame(video, whole)));
      if (!this.doubt.answer(seen)) return;
      console.warn('GPU ไม่เห็นคนที่ CPU เห็น เปลี่ยนไปใช้ CPU');
      // พยานหาคนได้อย่างเดียว ตัวที่จะใช้จริงต้องดูท่าทางได้ด้วย
      this.better = await openLink({ ...this.options, delegate: 'CPU' });
    } catch (error) {
      console.warn('ให้ CPU ช่วยดูไม่ได้', error);
      this.canAsk = false;
      this.dismiss();
    } finally {
      this.asking = false;
      if (this.link.delegate === 'CPU' || !this.canAsk) this.dismiss();
    }
  }

  private dismiss(): void {
    this.witness?.close();
    this.witness = null;
  }
}

/** เห็นชัดพอจะเป็นเป้าได้ */
const sawSomeone = ({ boxes }: EngineResult) => decodeBoxes(boxes).some((f) => f.score >= CONFIG.tracking.newScore);

async function createMainThreadDetector(options: EngineOptions): Promise<Detector> {
  const { Engine } = await import('./engine');
  const engine = await Engine.create(options);
  const info: DetectorInfo = { thread: 'main', delegate: engine.delegate };
  return {
    info,
    async detect(video, { job, region }) {
      const frame = await captureFrame(video, region);
      try {
        return { ...engine.run(job, frame), job, region };
      } catch (error) {
        await engine.fallBackToCpu();
        info.delegate = engine.delegate;
        throw error;
      } finally {
        frame.close();
      }
    },
  };
}

let shrinker: OffscreenCanvasRenderingContext2D | null | undefined;

/** ตัดเฉพาะส่วนที่ต้องตรวจและย่อก่อนส่ง ย่อด้วย canvas ซึ่งใช้ GPU ไม่ต้องคัดลอกภาพกล้องทั้งใบ */
async function captureFrame(video: HTMLVideoElement, region: Rect): Promise<ImageBitmap> {
  const { x, y, width: w, height: h } = region;
  const scale = Math.min(1, CONFIG.detector.inputLongSide / Math.max(w, h));
  const [width, height] = [Math.round(w * scale), Math.round(h * scale)];
  shrinker ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
  if (!shrinker) return createImageBitmap(video, x, y, w, h, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' });
  const { canvas } = shrinker;
  if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
  shrinker.imageSmoothingQuality = 'medium';
  shrinker.drawImage(video, x, y, w, h, 0, 0, width, height);
  return canvas.transferToImageBitmap();
}
