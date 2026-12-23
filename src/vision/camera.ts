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

/** ขอกล้องหลังจากระบบ ไม่ขอไมโครโฟน */
async function openStream(): Promise<MediaStream> {
  if (!window.isSecureContext) throw new CameraError('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
  const { width, height, frameRate } = CONFIG.camera;
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: width },
        height: { ideal: height },
        frameRate: { ideal: frameRate },
      },
    });
  } catch (error) {
    throw toCameraError(error);
  }
}

/** เปิดแล้วปิดทันที แค่ให้เบราว์เซอร์ถามสิทธิ์ก่อนเข้าเกม */
export async function askCameraPermission(): Promise<void> {
  const stream = await openStream();
  stream.getTracks().forEach((track) => track.stop());
}

/** ไม่บันทึกภาพ */
export class Camera {
  private stream: MediaStream | null = null;
  /** ระบบปิดกล้องกลางเกม เช่น มีสายเข้า หรือแอปอื่นแย่งกล้อง */
  onLost: (() => void) | null = null;

  constructor(readonly video: HTMLVideoElement) {
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
  }

  get live(): boolean {
    return this.stream?.getVideoTracks()[0]?.readyState === 'live';
  }

  /** ต้องเรียกหลังผู้ใช้แตะปุ่ม */
  async start(): Promise<void> {
    this.stop();
    this.stream = await openStream();

    const track = this.stream.getVideoTracks()[0];
    track?.addEventListener('ended', () => this.onLost?.());
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  /** iPhone หยุดวิดีโอเองเมื่อสลับแอป เรียกตอนกลับมา */
  async resume(): Promise<void> {
    if (!this.live) await this.start();
    else if (this.video.paused) await this.video.play();
  }

  stop(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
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
