import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import { encodeLooks } from '../core/look';
import { decodePoses, POSE_POINTS, POSE_STRIDE } from '../core/pose';
import { LookReader } from './look-reader';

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
  /** สีเสื้อของแต่ละคนตามลำดับเดียวกับ poses ว่างถ้าไม่ได้ขอ */
  looks: Float32Array<ArrayBuffer>;
  inferMs: number;
}

/** ครอบ PoseLandmarker ใช้ร่วมกันทั้งใน worker และ main thread */
export class PoseEngine {
  private lastTimestamp = 0;
  private reader: LookReader | null = null;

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

  detect(frame: ImageBitmap | HTMLVideoElement | OffscreenCanvas, timestamp: number, readLooks = false): EngineResult {
    // โหมด VIDEO บังคับให้เวลาเดินหน้าเสมอ
    this.lastTimestamp = Math.max(this.lastTimestamp + 1, timestamp);
    const started = performance.now();
    const { landmarks } = this.landmarker.detectForVideo(frame, this.lastTimestamp);
    const poses = new Float32Array(landmarks.length * POSE_POINTS * POSE_STRIDE);
    let i = 0;
    for (const pose of landmarks) {
      for (const p of pose) {
        poses[i++] = p.x;
        poses[i++] = p.y;
        poses[i++] = p.visibility;
      }
    }
    return { poses, looks: readLooks ? this.looksOf(frame, poses) : new Float32Array(0), inferMs: performance.now() - started };
  }

  private looksOf(frame: ImageBitmap | HTMLVideoElement | OffscreenCanvas, poses: Float32Array): Float32Array<ArrayBuffer> {
    this.reader ??= new LookReader();
    const [width, height] = 'videoWidth' in frame ? [frame.videoWidth, frame.videoHeight] : [frame.width, frame.height];
    return encodeLooks(this.reader.read(frame, decodePoses(poses, { x: 0, y: 0, width, height })));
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
