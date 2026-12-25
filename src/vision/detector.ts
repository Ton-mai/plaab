import { CONFIG } from '../config';
import { Doubt } from '../core/doubt';
import type { Rect } from '../core/geometry';
import { saveSettings, settings } from '../settings';
import { openLink, type Link } from './link';
import type { Delegate, EngineOptions, EngineResult } from './pose-engine';

export interface DetectorInfo {
  thread: 'worker' | 'main';
  delegate: Delegate;
}

export interface Detector {
  readonly info: DetectorInfo;
  /** ส่งได้ทีละเฟรม ถ้าเฟรมก่อนยังไม่เสร็จจะต่อคิว */
  detect(video: HTMLVideoElement, region: Rect): Promise<Detection>;
}

export interface Detection extends EngineResult {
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
    modelUrl: new URL('models/pose_landmarker_lite.task', document.baseURI).href,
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

class WorkerDetector implements Detector {
  /** ออกจากเกมแล้วเข้าใหม่เร็ว ๆ เฟรมค้างของเกมก่อนต้องจบก่อน */
  private last: Promise<unknown> = Promise.resolve();
  private readonly doubt = new Doubt();
  /** ตัวบน CPU เปิดเฉพาะตอนสงสัยว่า GPU เพี้ยน ทำงานแยก ตัวหลักไม่ต้องรอ */
  private witness: Link | null = null;
  private asking = false;
  /** เคยพิสูจน์แล้วว่า GPU ใช้ได้กับเบราว์เซอร์รุ่นนี้ ไม่ต้องสงสัยอีก */
  private canAsk = settings.gpuWorksOn !== navigator.userAgent;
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

  detect(video: HTMLVideoElement, region: Rect): Promise<Detection> {
    const result = this.last.then(() => this.send(video, region));
    this.last = result.catch(() => {});
    return result;
  }

  private async send(video: HTMLVideoElement, region: Rect): Promise<Detection> {
    // GPU ค้างหรือพังครั้งหนึ่งแล้วมักเป็นอีก ใช้ CPU ไปเลย
    if (this.better || this.link.broken) {
      this.link.close();
      const spare = this.better ?? (this.asking ? null : this.witness);
      if (spare === this.witness) this.witness = null;
      this.better = null;
      this.link = spare ?? (await openLink({ ...this.options, delegate: 'CPU' }));
      this.info.delegate = this.link.delegate;
    }
    const result = await this.link.run(await captureFrame(video, region));
    if (this.link.delegate === 'GPU') this.check(video, result.turns.length > 0);
    return { ...result, region };
  }

  /** GPU ไม่เห็นใครนาน ให้ CPU ดูภาพตอนนี้ด้วย ถ้า CPU เห็นคนซ้ำ ๆ เปลี่ยนไปใช้ CPU */
  private check(video: HTMLVideoElement, seen: boolean): void {
    // บอกทุกครั้งที่ GPU เห็นคน แม้ยังรอ CPU อยู่ คำตอบที่ค้างจะได้ไม่ถูกนับ
    if (seen) this.doubt.clear();
    else this.doubt.miss();
    if (!this.canAsk) return;
    if (this.doubt.over) {
      this.canAsk = false;
      saveSettings({ gpuWorksOn: navigator.userAgent });
      if (!this.asking) this.dismiss();
    } else if (!seen && !this.asking && this.doubt.shouldAsk(performance.now())) void this.ask(video);
  }

  private async ask(video: HTMLVideoElement): Promise<void> {
    this.asking = true;
    try {
      this.witness ??= await openLink({ ...this.options, delegate: 'CPU' });
      const whole = { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight };
      if (!whole.width) return;
      const { turns } = await this.witness.run(await captureFrame(video, whole));
      if (!this.doubt.answer(turns.length > 0)) return;
      console.warn('GPU ไม่เห็นคนที่ CPU เห็น เปลี่ยนไปใช้ CPU');
      this.better = this.witness;
      this.witness = null;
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

async function createMainThreadDetector(options: EngineOptions): Promise<Detector> {
  const { PoseEngine } = await import('./pose-engine');
  const engine = await PoseEngine.create(options);
  const info: DetectorInfo = { thread: 'main', delegate: engine.delegate };
  return {
    info,
    async detect(video, wanted) {
      // เครื่องเก่าที่ไม่มี createImageBitmap ตรวจได้แต่ทั้งภาพ
      const canCrop = typeof createImageBitmap !== 'undefined';
      const region = canCrop ? wanted : { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight };
      const frame = canCrop ? await captureFrame(video, region) : video;
      try {
        return { ...engine.detect(frame), region };
      } catch (error) {
        await engine.fallBackToCpu();
        info.delegate = engine.delegate;
        throw error;
      } finally {
        if ('close' in frame) frame.close();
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
