import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import { chestTurn, POSE_POINTS, POSE_STRIDE } from '../core/pose';

export type Delegate = 'GPU' | 'CPU';

export interface EngineOptions {
  /** URL เต็ม เพราะใน worker ใช้ path สัมพัทธ์กับหน้าเว็บไม่ได้ */
  wasmBase: string;
  modelUrl: string;
  /** true ใน module worker, false บน main thread */
  useModule: boolean;
  delegate?: Delegate | undefined;
}

export interface EngineResult {
  poses: Float32Array<ArrayBuffer>;
  /** อกของแต่ละคนหันไปทางไหน ตามลำดับเดียวกับ poses NaN คือดูไม่ออก */
  turns: Float32Array<ArrayBuffer>;
  inferMs: number;
}

/** ครอบ PoseLandmarker ใช้ร่วมกันทั้งใน worker และ main thread */
export class PoseEngine {
  private lastTimestamp = 0;

  private constructor(
    private landmarker: PoseLandmarker,
    private readonly options: EngineOptions,
    public delegate: Delegate,
  ) {}

  /** ลอง GPU ก่อน ถ้าสร้างไม่ได้หรือรันเฟรมแรกไม่ได้ให้ใช้ CPU */
  static async create(options: EngineOptions): Promise<PoseEngine> {
    const order: Delegate[] = options.delegate ? [options.delegate] : ['GPU', 'CPU'];
    let lastError: unknown;
    for (const delegate of order) {
      try {
        const engine = new PoseEngine(await load(options, delegate), options, delegate);
        engine.warmUp();
        return engine;
      } catch (error) {
        lastError = error;
        console.warn(`เริ่มตัวตรวจจับแบบ ${delegate} ไม่สำเร็จ`, error);
      }
    }
    throw lastError;
  }

  detect(frame: ImageBitmap | HTMLVideoElement | OffscreenCanvas, timestamp: number): EngineResult {
    // โหมด VIDEO บังคับให้เวลาเดินหน้าเสมอ
    this.lastTimestamp = Math.max(this.lastTimestamp + 1, timestamp);
    const started = performance.now();
    const { landmarks, worldLandmarks } = this.landmarker.detectForVideo(frame, this.lastTimestamp);
    const poses = new Float32Array(landmarks.length * POSE_POINTS * POSE_STRIDE);
    let i = 0;
    for (const pose of landmarks) {
      for (const p of pose) {
        poses[i++] = p.x;
        poses[i++] = p.y;
        poses[i++] = p.visibility;
      }
    }
    return { poses, turns: Float32Array.from(landmarks, (_, k) => chestTurn(worldLandmarks[k])), inferMs: performance.now() - started };
  }

  /** GPU ของบางเครื่องพังกลางทาง สลับไป CPU คืน false ถ้าใช้ CPU อยู่แล้ว */
  async fallBackToCpu(): Promise<boolean> {
    if (this.delegate === 'CPU') return false;
    try {
      this.landmarker.close();
    } catch {
      // ตัวเดิมพังไปแล้ว ปิดไม่ได้ก็ไม่เป็นไร
    }
    this.landmarker = await load(this.options, 'CPU');
    this.delegate = 'CPU';
    return true;
  }

  private warmUp(): void {
    if (typeof OffscreenCanvas === 'undefined') return;
    const blank = new OffscreenCanvas(256, 144);
    const ctx = blank.getContext('2d');
    if (!ctx) return;
    ctx.fillRect(0, 0, blank.width, blank.height);
    this.detect(blank, performance.now());
  }
}

async function load(options: EngineOptions, delegate: Delegate): Promise<PoseLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(options.wasmBase, options.useModule);
  const { numPoses, minPoseDetectionConfidence, minPosePresenceConfidence, minTrackingConfidence } =
    CONFIG.detector;
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: options.modelUrl, delegate },
    runningMode: 'VIDEO',
    numPoses,
    minPoseDetectionConfidence,
    minPosePresenceConfidence,
    minTrackingConfidence,
    outputSegmentationMasks: false,
  });
}
