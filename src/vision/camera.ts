import { CONFIG } from '../config';

export type CameraProblem = 'insecure' | 'unsupported' | 'denied' | 'missing' | 'busy' | 'unknown';

export class CameraError extends Error {
  constructor(
    readonly problem: CameraProblem,
    detail = '',
  ) {
    super(`${problem} ${detail}`.trim());
  }
}

/** ความสามารถที่ TypeScript ยังไม่รู้จัก มีใน Chrome Android ส่วน iPhone มีบางตัว */
interface LensCapabilities extends MediaTrackCapabilities {
  focusMode?: string[];
  exposureMode?: string[];
  whiteBalanceMode?: string[];
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const videoTrack = (stream: MediaStream) => stream.getVideoTracks()[0];
const close = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());
const capabilities = (track: MediaStreamTrack | undefined): LensCapabilities => track?.getCapabilities?.() ?? {};

/** เลนส์ที่เลือกแล้ว undefined คือยังไม่เคยเลือก null คือใช้ที่ระบบให้มา */
let lens: string | null | undefined;

async function request(deviceId?: string | null): Promise<MediaStream> {
  const { width, height, frameRate } = CONFIG.camera;
  try {
    // ไม่ขอไมโครโฟน
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
        width: { ideal: width },
        height: { ideal: height },
        frameRate: { ideal: frameRate },
      },
    });
  } catch (error) {
    throw toCameraError(error);
  }
}

/** เปิดกล้องหลังตัวที่โฟกัสเองได้ */
async function openStream(): Promise<MediaStream> {
  if (!window.isSecureContext) throw new CameraError('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
  let stream: MediaStream;
  try {
    stream = await request(lens);
  } catch (error) {
    if (!(error instanceof CameraError) || (error.problem !== 'busy' && !lens)) throw error;
    // กล้องเพิ่งถูกปิด บางเครื่องยังคืนไม่เสร็จ หรือเลนส์ที่จำไว้ใช้ไม่ได้แล้ว
    lens = undefined;
    await wait(CONFIG.camera.reopenMs);
    stream = await request();
  }
  if (lens === undefined) stream = await chooseLens(stream);
  await tune(videoTrack(stream));
  return stream;
}

/**
 * Android ที่มีกล้องหลังหลายตัว เบราว์เซอร์อาจเปิดเลนส์มุมกว้างที่โฟกัสไม่ได้ ภาพจึงเบลอ
 * ลองตัวอื่นจนเจอตัวที่โฟกัสต่อเนื่องได้ iPhone เลือกกล้องหลักให้อยู่แล้ว
 */
async function chooseLens(stream: MediaStream): Promise<MediaStream> {
  lens = null;
  const canFocus = (s: MediaStream) => capabilities(videoTrack(s)).focusMode?.includes('continuous') ?? false;
  const supported = navigator.mediaDevices.getSupportedConstraints() as { focusMode?: boolean };
  if (!/Android/.test(navigator.userAgent) || !supported.focusMode || canFocus(stream)) return stream;
  const current = videoTrack(stream)?.getSettings().deviceId;
  const others = (await navigator.mediaDevices.enumerateDevices().catch(() => []))
    .filter((d) => d.kind === 'videoinput' && d.deviceId && d.deviceId !== current && /back|rear|environment/i.test(d.label))
    .slice(0, CONFIG.camera.maxLensTries);
  if (others.length === 0) return stream;
  // เปิดกล้องได้ทีละตัว
  close(stream);
  for (const { deviceId } of others) {
    const candidate = await request(deviceId).catch(() => null);
    if (!candidate) continue;
    if (canFocus(candidate)) {
      lens = deviceId;
      return candidate;
    }
    close(candidate);
  }
  return request();
}

/** โฟกัส แสง และสีปรับเองต่อเนื่อง ตั้งทีละอย่าง เพราะบางเครื่องปฏิเสธทั้งชุดถ้ามีตัวเดียวใช้ไม่ได้ */
async function tune(track: MediaStreamTrack | undefined): Promise<void> {
  const can = capabilities(track);
  for (const mode of ['focusMode', 'exposureMode', 'whiteBalanceMode'] as const) {
    if (!can[mode]?.includes('continuous')) continue;
    await track!.applyConstraints({ advanced: [{ [mode]: 'continuous' } as MediaTrackConstraintSet] }).catch((error: unknown) => console.warn(mode, error));
  }
}

/** เปิดแล้วปิดทันที ให้เบราว์เซอร์ถามสิทธิ์ และเลือกเลนส์ไว้ก่อนเข้าเกม */
export async function askCameraPermission(): Promise<void> {
  close(await openStream());
}

/** ไม่บันทึกภาพ */
export class Camera {
  private stream: MediaStream | null = null;
  private opening: Promise<void> | null = null;
  /** เพิ่มทุกครั้งที่สั่งหยุด กล้องที่เปิดเสร็จทีหลังจะได้ถูกปิด */
  private turn = 0;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private lastTime = 0;
  private stuckMs = 0;
  private revivals: number[] = [];
  private lowered = false;
  /** กล้องดับและเปิดใหม่เองไม่สำเร็จ เช่น แอปอื่นแย่งกล้อง */
  onLost: (() => void) | null = null;

  constructor(readonly video: HTMLVideoElement) {
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
  }

  get live(): boolean {
    return !!this.stream && videoTrack(this.stream)?.readyState === 'live';
  }

  /** ต้องเรียกหลังผู้ใช้แตะปุ่ม */
  start(): Promise<void> {
    this.opening ??= this.open().finally(() => (this.opening = null));
    return this.opening;
  }

  private async open(): Promise<void> {
    this.release();
    const { turn } = this;
    const stream = await openStream();
    if (turn !== this.turn) {
      close(stream);
      return;
    }
    this.stream = stream;
    videoTrack(stream)?.addEventListener('ended', () => {
      if (this.stream === stream) this.revive();
    });
    this.video.srcObject = stream;
    if (this.lowered) await this.applyLower();
    await this.video.play();
    this.stuckMs = 0;
    this.watchdog ??= setInterval(() => this.check(), CONFIG.camera.checkMs);
  }

  /** iPhone หยุดวิดีโอเองเมื่อสลับแอป เรียกตอนกลับมา */
  async resume(): Promise<void> {
    this.stuckMs = 0;
    if (!this.live) return this.start();
    if (this.video.paused) await this.video.play();
    await tune(videoTrack(this.stream!));
  }

  /** เครื่องวาดภาพไม่ทัน ลดความละเอียดลง */
  lower(): void {
    if (this.lowered) return;
    this.lowered = true;
    void this.applyLower();
  }

  private async applyLower(): Promise<void> {
    const { lowWidth, lowHeight, frameRate } = CONFIG.camera;
    const track = this.stream && videoTrack(this.stream);
    await track?.applyConstraints({ width: { ideal: lowWidth }, height: { ideal: lowHeight }, frameRate: { ideal: frameRate } }).catch((error: unknown) => console.warn('ลดความละเอียดไม่ได้', error));
    await tune(track ?? undefined);
  }

  /** ภาพค้างทั้งที่กล้องยังบอกว่าเปิดอยู่ เกิดหลังมีสายเข้าหรือสลับแอป */
  private check(): void {
    if (document.visibilityState !== 'visible' || this.opening) return;
    const { currentTime } = this.video;
    this.stuckMs = currentTime === this.lastTime ? this.stuckMs + CONFIG.camera.checkMs : 0;
    this.lastTime = currentTime;
    if (this.stuckMs >= CONFIG.camera.stuckMs) this.revive();
  }

  private revive(): void {
    // สลับแอปอยู่ รอเปิดตอนกลับมา
    if (document.visibilityState !== 'visible' || this.opening) return;
    const now = performance.now();
    this.revivals = this.revivals.filter((at) => now - at < CONFIG.camera.reviveWindowMs);
    if (this.revivals.length >= CONFIG.camera.maxRevivals) {
      this.onLost?.();
      return;
    }
    this.revivals.push(now);
    console.warn('กล้องหยุด เปิดใหม่');
    this.start().catch(() => this.onLost?.());
  }

  stop(): void {
    clearInterval(this.watchdog);
    this.watchdog = undefined;
    this.release();
  }

  private release(): void {
    this.turn += 1;
    if (this.stream) close(this.stream);
    this.stream = null;
    this.video.srcObject = null;
  }
}

function toCameraError(error: unknown): CameraError {
  const name = error instanceof DOMException ? error.name : '';
  const detail = error instanceof Error ? error.message : String(error);
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new CameraError('denied', detail);
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new CameraError('missing', detail);
    case 'NotReadableError':
    case 'AbortError':
      return new CameraError('busy', detail);
    default:
      return new CameraError('unknown', detail);
  }
}
