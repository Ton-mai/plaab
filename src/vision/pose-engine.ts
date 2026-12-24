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
  private constructor(
    private landmarker: PoseLandmarker,
    private readonly options: EngineOptions,
    public delegate: Delegate,
  ) {}

  /** ลอง GPU ก่อน ถ้าสร้างไม่ได้หรือรันเฟรมแรกไม่ได้ให้ใช้ CPU */
  static async create(options: EngineOptions, onLoaded: (delegate: Delegate) => void = () => {}): Promise<PoseEngine> {
    const order: Delegate[] = options.delegate ? [options.delegate] : ['GPU', 'CPU'];
    let lastError: unknown;
    for (const delegate of order) {
      try {
        const engine = new PoseEngine(await load(options, delegate), options, delegate);
        onLoaded(delegate);
        engine.warmUp();
        return engine;
      } catch (error) {
        lastError = error;
        console.warn(`เริ่มตัวตรวจจับแบบ ${delegate} ไม่สำเร็จ`, error);
      }
    }
    throw lastError;
  }

  detect(frame: Frame): EngineResult {
    return run(this.landmarker, frame);
  }

  /** GPU ของบางเครื่องพังกลางทาง สลับไป CPU (ใน worker ใช้วิธีเปิด worker ใหม่แทน) */
  async fallBackToCpu(): Promise<void> {
    if (this.delegate === 'CPU') return;
    close(this.landmarker);
    this.landmarker = await load(this.options, 'CPU');
    this.delegate = 'CPU';
  }

  private warmUp(): void {
    if (typeof OffscreenCanvas === 'undefined') return;
    const blank = new OffscreenCanvas(256, 144);
    const ctx = blank.getContext('2d');
    if (!ctx) return;
    ctx.fillRect(0, 0, blank.width, blank.height);
    this.detect(blank);
  }
}

type Frame = ImageBitmap | HTMLVideoElement | OffscreenCanvas;

function run(landmarker: PoseLandmarker, frame: Frame): EngineResult {
  const started = performance.now();
  const { landmarks, worldLandmarks } = landmarker.detect(frame);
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

function close(landmarker: PoseLandmarker): void {
  try {
    landmarker.close();
  } catch {
    // ตัวเดิมพังไปแล้ว ปิดไม่ได้ก็ไม่เป็นไร
  }
}

async function load(options: EngineOptions, delegate: Delegate): Promise<PoseLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(options.wasmBase, options.useModule);
  if (options.useModule) {
    // MediaPipe ลบ ModuleFactory ทิ้งหลังเปิดตัวแรก และไฟล์เดิมไม่ถูกรันซ้ำ ไม่ใส่คืนแล้ว GPU ใช้ไม่ได้ จะเปิดตัวบน CPU ต่อไม่ได้
    const loader = (await import(/* @vite-ignore */ fileset.wasmLoaderPath)) as { default: unknown };
    (self as unknown as { ModuleFactory: unknown }).ModuleFactory = loader.default;
  }
  const { numPoses, minPoseDetectionConfidence, minPosePresenceConfidence } = CONFIG.detector;
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: options.modelUrl, delegate },
    // ตรวจใหม่ทุกภาพ โหมด VIDEO เกาะคนเดิมจนมองข้ามคนที่โดนบัง และหลงเมื่อสลับไปส่องกลางภาพ การติดตามทำเองใน tracker.ts
    runningMode: 'IMAGE',
    numPoses,
    minPoseDetectionConfidence,
    minPosePresenceConfidence,
    outputSegmentationMasks: false,
  });
}
