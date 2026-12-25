import { FilesetResolver, ObjectDetector, PoseLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import { chestTurn, POSE_POINTS, POSE_STRIDE } from '../core/pose';
import type { Job } from '../core/scanner';
import { BOX_STRIDE } from '../core/tracker';

export type Delegate = 'GPU' | 'CPU';

export interface EngineOptions {
  /** URL เต็ม เพราะใน worker ใช้ path สัมพัทธ์กับหน้าเว็บไม่ได้ */
  wasmBase: string;
  finderUrl: string;
  /** null คือหาคนอย่างเดียว */
  poserUrl: string | null;
  /** true ใน module worker, false บน main thread */
  useModule: boolean;
  delegate?: Delegate | undefined;
}

/** งาน find ได้ boxes งาน pose ได้ poses กับ turns อย่างที่เหลือว่าง */
export interface EngineResult {
  /** x, y, กว้าง, สูง (สัดส่วน 0-1 ของภาพที่ส่งมา) และความมั่นใจ ต่อคน */
  boxes: Float32Array<ArrayBuffer>;
  poses: Float32Array<ArrayBuffer>;
  /** อกของแต่ละคนหันไปทางไหน ตามลำดับเดียวกับ poses NaN คือดูไม่ออก */
  turns: Float32Array<ArrayBuffer>;
  inferMs: number;
}

interface Models {
  finder: ObjectDetector;
  poser: PoseLandmarker | null;
}

/** ตัวหาคนกับตัวดูท่าทาง ใช้ร่วมกันทั้งใน worker และ main thread */
export class Engine {
  private constructor(
    private models: Models,
    private readonly options: EngineOptions,
    public delegate: Delegate,
  ) {}

  /** ลอง GPU ก่อน ถ้าสร้างไม่ได้หรือรันเฟรมแรกไม่ได้ให้ใช้ CPU */
  static async create(options: EngineOptions, onLoaded: (delegate: Delegate) => void = () => {}): Promise<Engine> {
    const order: Delegate[] = options.delegate ? [options.delegate] : ['GPU', 'CPU'];
    let lastError: unknown;
    for (const delegate of order) {
      try {
        const engine = new Engine(await load(options, delegate), options, delegate);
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

  run(job: Job, frame: Frame): EngineResult {
    const started = performance.now();
    const result = job === 'find' ? { boxes: this.find(frame), ...NO_POSES() } : { boxes: new Float32Array(0), ...this.pose(frame) };
    return { ...result, inferMs: performance.now() - started };
  }

  private find(frame: Frame): Float32Array<ArrayBuffer> {
    const { detections } = this.models.finder.detect(frame);
    const boxes = new Float32Array(detections.length * BOX_STRIDE);
    detections.forEach(({ boundingBox: b, categories }, i) => {
      if (b) boxes.set([b.originX / frame.width, b.originY / frame.height, b.width / frame.width, b.height / frame.height, categories[0]?.score ?? 0], i * BOX_STRIDE);
    });
    return boxes;
  }

  private pose(frame: Frame): Pick<EngineResult, 'poses' | 'turns'> {
    if (!this.models.poser) return NO_POSES();
    const { landmarks, worldLandmarks } = this.models.poser.detect(frame);
    const poses = new Float32Array(landmarks.length * POSE_POINTS * POSE_STRIDE);
    let i = 0;
    for (const pose of landmarks) {
      for (const p of pose) {
        poses[i++] = p.x;
        poses[i++] = p.y;
        poses[i++] = p.visibility;
      }
    }
    return { poses, turns: Float32Array.from(landmarks, (_, k) => chestTurn(worldLandmarks[k], landmarks[k])) };
  }

  /** GPU ของบางเครื่องพังกลางทาง สลับไป CPU (ใน worker ใช้วิธีเปิด worker ใหม่แทน) */
  async fallBackToCpu(): Promise<void> {
    if (this.delegate === 'CPU') return;
    close(this.models);
    this.models = await load(this.options, 'CPU');
    this.delegate = 'CPU';
  }

  private warmUp(): void {
    if (typeof OffscreenCanvas === 'undefined') return;
    const blank = new OffscreenCanvas(256, 144);
    const ctx = blank.getContext('2d');
    if (!ctx) return;
    ctx.fillRect(0, 0, blank.width, blank.height);
    this.run('find', blank);
    this.run('pose', blank);
  }
}

/** ภาพที่รู้ขนาดเป็นพิกเซล */
type Frame = ImageBitmap | HTMLCanvasElement | OffscreenCanvas;

const NO_POSES = () => ({ poses: new Float32Array(0), turns: new Float32Array(0) });

function close(models: Models): void {
  for (const model of [models.finder, models.poser]) {
    try {
      model?.close();
    } catch {
      // ตัวเดิมพังไปแล้ว ปิดไม่ได้ก็ไม่เป็นไร
    }
  }
}

async function load(options: EngineOptions, delegate: Delegate): Promise<Models> {
  const fileset = await FilesetResolver.forVisionTasks(options.wasmBase, options.useModule);
  const loader = options.useModule ? ((await import(/* @vite-ignore */ fileset.wasmLoaderPath)) as { default: unknown }) : null;
  const prepare = () => {
    // MediaPipe ลบ ModuleFactory ทิ้งหลังเปิดแต่ละตัว และไฟล์เดิมไม่ถูกรันซ้ำ ไม่ใส่คืนแล้วเปิดตัวต่อไปไม่ได้
    if (loader) (self as unknown as { ModuleFactory: unknown }).ModuleFactory = loader.default;
  };
  const { maxPeople, minScore, numPoses, minPoseDetectionConfidence, minPosePresenceConfidence } = CONFIG.detector;
  prepare();
  const finder = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: options.finderUrl, delegate },
    runningMode: 'IMAGE',
    categoryAllowlist: ['person'],
    maxResults: maxPeople,
    scoreThreshold: minScore,
  });
  if (!options.poserUrl) return { finder, poser: null };
  prepare();
  const poser = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: options.poserUrl, delegate },
    // ตรวจใหม่ทุกภาพ เพราะแต่ละรอบตัดภาพมาคนละคน การติดตามทำเองใน tracker.ts
    runningMode: 'IMAGE',
    numPoses,
    minPoseDetectionConfidence,
    minPosePresenceConfidence,
    outputSegmentationMasks: false,
  });
  return { finder, poser };
}
