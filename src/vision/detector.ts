import { CONFIG } from '../config';
import { centerCrop, type Rect } from '../core/geometry';
import type { Delegate, EngineOptions, EngineResult } from './pose-engine';
import type { FromWorker, ToWorker } from './protocol';

export interface DetectorInfo {
  thread: 'worker' | 'main';
  delegate: Delegate;
}

export interface Detector {
  readonly info: DetectorInfo;
  /** ส่งได้ทีละเฟรม ถ้าเฟรมก่อนยังไม่เสร็จจะต่อคิว readLooks คืออ่านสีเสื้อด้วย */
  detect(video: HTMLVideoElement, timestamp: number, zoom: number, readLooks: boolean): Promise<Detection>;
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
  private pending: { resolve: (r: EngineResult) => void; reject: (e: Error) => void } | null = null;

  private constructor(
    private readonly worker: Worker,
    readonly info: DetectorInfo,
  ) {
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'result') {
        this.info.delegate = data.delegate;
        this.pending?.resolve(data);
      } else if (data.type === 'frame-failed') {
        this.pending?.reject(new Error(data.message));
      }
      this.pending = null;
    };
    worker.onerror = (event) => {
      this.pending?.reject(new Error(event.message));
      this.pending = null;
    };
  }

  static create(options: EngineOptions): Promise<WorkerDetector> {
    const worker = new Worker(new URL('./pose-worker.ts', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      const fail = (message: string) => {
        worker.terminate();
        reject(new Error(message));
      };
      worker.onerror = (event) => fail(event.message || 'โหลด worker ไม่สำเร็จ');
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'ready') {
          resolve(new WorkerDetector(worker, { thread: 'worker', delegate: data.delegate }));
        } else if (data.type === 'init-failed') {
          fail(data.message);
        }
      };
      worker.postMessage({ type: 'init', options } satisfies ToWorker);
    });
  }

  detect(video: HTMLVideoElement, timestamp: number, zoom: number, readLooks: boolean): Promise<Detection> {
    const result = this.last.then(() => this.send(video, timestamp, zoom, readLooks));
    this.last = result.catch(() => {});
    return result;
  }

  private async send(video: HTMLVideoElement, timestamp: number, zoom: number, readLooks: boolean): Promise<Detection> {
    const region = regionOf(video, zoom);
    const bitmap = await captureFrame(video, region);
    return new Promise((resolve, reject) => {
      this.pending = { resolve: (r) => resolve({ ...r, region }), reject };
      this.worker.postMessage({ type: 'frame', bitmap, timestamp, readLooks } satisfies ToWorker, [bitmap]);
    });
  }
}

async function createMainThreadDetector(options: EngineOptions): Promise<Detector> {
  const { PoseEngine } = await import('./pose-engine');
  const engine = await PoseEngine.create(options);
  const info: DetectorInfo = { thread: 'main', delegate: engine.delegate };
  return {
    info,
    async detect(video, timestamp, zoom, readLooks) {
      // เครื่องเก่าที่ไม่มี createImageBitmap ตรวจทั้งภาพ ซูมแล้วยังเล่นได้แต่ไม่ชัดขึ้น
      const canCrop = zoom > 1 && typeof createImageBitmap !== 'undefined';
      const region = regionOf(video, canCrop ? zoom : 1);
      const frame = canCrop ? await captureFrame(video, region) : video;
      try {
        return { ...engine.detect(frame, timestamp, readLooks), region };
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

function regionOf(video: HTMLVideoElement, zoom: number): Rect {
  return centerCrop({ width: video.videoWidth, height: video.videoHeight }, zoom);
}

/** ตัดเฉพาะส่วนที่ต้องตรวจและย่อก่อนส่ง ลดงานคัดลอก */
function captureFrame(video: HTMLVideoElement, region: Rect): Promise<ImageBitmap> {
  const { x, y, width: w, height: h } = region;
  const scale = Math.min(1, CONFIG.detector.inputLongSide / Math.max(w, h));
  return createImageBitmap(video, x, y, w, h, {
    resizeWidth: Math.round(w * scale),
    resizeHeight: Math.round(h * scale),
    resizeQuality: 'low',
  });
}
