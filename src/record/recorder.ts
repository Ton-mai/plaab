import { CONFIG } from '../config';
import { ClipPace, clipName, clipSize, minutes, pickFormat } from '../core/clip';
import type { Sound, SoundTap } from '../fx/audio';
import type { GunView } from '../gun/view';
import { quality } from '../quality';
import type { Hud } from '../ui/hud';
import type { Overlay } from '../ui/overlay';
import { Compositor } from './compositor';
import { Picture } from './picture';

export interface Clip {
  file: File;
  ms: number;
  /** ภาพต่อวินาทีที่ได้จริง */
  fps: number;
  /** ภาพสุดท้ายของคลิป iPhone ไม่แสดงภาพของวิดีโอจนกว่าจะกดเล่น */
  poster: string;
}

interface Take {
  recorder: MediaRecorder;
  picture: Picture;
  chunks: Blob[];
  ms: number;
  frames: number;
  /** เวลาที่ใช้วาดคลิปต่อภาพโดยเฉลี่ย */
  costMs: number;
  drawnAt: number;
  pace: ClipPace;
  /** เลิกฟังจังหวะกล้อง */
  unwatch(): void;
  /** เริ่มอัดได้ตั้งแต่เวลานี้ การ์ดจอยังไม่พร้อมคือ Infinity */
  readyAt: number;
  aim: { zoom: number; aim: number };
  audio: SoundTap | null;
}

/** ปืนวาดคนละจังหวะกับเกม รอเท่านี้ให้ภาพมาครบก่อน ไม่อย่างนั้นคลิปจะขึ้นต้นด้วยจอดำหรือไม่มีปืน */
const REHEARSAL_MS = 250;
/** ระบบเสียงยังหลับอยู่ (เพิ่งรับสาย สลับแอป หรือเครื่องหนัก) รอให้ตื่นได้อีกเท่านี้ */
const SOUND_PATIENCE_MS = 1000;

/** บอกทุกครั้งที่กล้องมีภาพใหม่ คืนฟังก์ชันเลิกบอก */
function watchFrames(video: HTMLVideoElement, tell: () => void): () => void {
  // เบราว์เซอร์เก่าไม่มี
  if (!('requestVideoFrameCallback' in video)) return () => {};
  const again = () => {
    tell();
    id = video.requestVideoFrameCallback(again);
  };
  let id = video.requestVideoFrameCallback(again);
  return () => video.cancelVideoFrameCallback(id);
}

/** อัดภาพในเกมพร้อมป้ายและเสียงเกม เก็บไว้ในเครื่องเท่านั้น เริ่มอัดเมื่อผู้เล่นกดเอง ไม่ใช้ไมค์ */
export class Recorder {
  private take: Take | null = null;

  constructor(
    private readonly hud: Hud,
    private readonly gun: GunView | null,
    private readonly sound: Sound,
    private readonly paint: (overlay: Overlay, now: number) => void,
    /** อัดครบเวลา หรือเครื่องหยุดอัดเอง */
    private readonly onCut: (reason: string) => void,
  ) {}

  get active(): boolean {
    return this.take !== null;
  }

  /** คืน false ถ้าเครื่องนี้อัดไม่ได้ */
  start(): boolean {
    if (this.take) return true;
    if (typeof MediaRecorder === 'undefined') return false;
    const type = pickFormat((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!type) return false;
    const { longest, lightLongest, videoBits, soundBits } = CONFIG.clip;
    const { clientWidth, clientHeight } = this.hud.root;
    const size = clipSize(clientWidth, clientHeight, quality.detail < 1 || quality.rest > 1 ? lightLongest : longest);
    let picture: Picture | null = null;
    const audio = this.sound.tap();
    try {
      const compositor = Compositor.get();
      picture = new Picture(compositor, this.hud, this.gun, this.paint, size);
      const stream = new MediaStream([...compositor.canvas.captureStream().getVideoTracks(), ...(audio?.stream.getAudioTracks() ?? [])]);
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: videoBits, audioBitsPerSecond: soundBits });
      const pace = new ClipPace();
      const unwatch = watchFrames(this.hud.video, () => pace.camera(performance.now()));
      const take: Take = { recorder, picture, chunks: [], ms: 0, frames: 0, costMs: 0, drawnAt: 0, pace, unwatch, readyAt: Infinity, aim: { zoom: 1, aim: 0 }, audio };
      recorder.addEventListener('dataavailable', ({ data }) => data.size > 0 && take.chunks.push(data));
      // เครื่องหยุดอัดเอง เช่น หน่วยความจำไม่พอ เก็บส่วนที่ได้ไว้
      for (const type of ['error', 'stop']) recorder.addEventListener(type, () => this.take === take && this.onCut('การอัดหยุดกลางคัน'));
      this.take = take;
      this.hud.setRecording(minutes(0));
      const ready = () => (take.readyAt = performance.now() + REHEARSAL_MS);
      picture.warmUp().then(ready, ready);
      return true;
    } catch (error) {
      console.warn('อัดคลิปไม่ได้', error);
      picture?.end();
      audio?.end();
      return false;
    }
  }

  /** เรียกทุกครั้งที่จอวาด แม้เกมจะข้ามเฟรมนั้น จอ 120 ภาพต่อวินาทีจะได้เก็บภาพกล้องตรงเวลา */
  frame(now: number, zoom: number, aim: number): void {
    const { take } = this;
    if (!take || take.recorder.state === 'paused' || take.readyAt === Infinity) return;
    const what = take.pace.next(now);
    if (!what) return;
    const gap = now - take.drawnAt;
    take.drawnAt = now;
    take.aim = { zoom, aim };
    try {
      take.picture.draw(now, zoom, aim, what === 'camera');
      take.costMs += (performance.now() - now - take.costMs) * 0.1;
    } catch (error) {
      console.warn('วาดคลิปไม่ได้', error);
      this.onCut('การอัดหยุดกลางคัน');
      return;
    }
    const heard = take.audio?.alive() ?? false;
    if (take.recorder.state === 'inactive') {
      if (now >= take.readyAt + (heard || !take.audio ? 0 : SOUND_PATIENCE_MS)) this.roll(take, heard);
      return;
    }
    const before = minutes(take.ms);
    take.ms += gap;
    take.frames += 1;
    const after = minutes(take.ms);
    if (after !== before) this.hud.setRecording(after);
    if (take.ms >= CONFIG.clip.maxMs) this.onCut('อัดครบเวลาแล้ว');
  }

  private roll(take: Take, heard: boolean): void {
    const { stream } = take.recorder;
    // ตัวอัดรอเสียงที่ไม่มาแล้วทิ้งภาพช่วงนั้น อัดแบบไม่มีเสียงดีกว่าคลิปขาด
    if (!heard) for (const track of stream.getAudioTracks()) stream.removeTrack(track);
    try {
      take.recorder.start(CONFIG.clip.pieceMs);
    } catch (error) {
      console.warn('อัดคลิปไม่ได้', error);
      this.onCut('การอัดหยุดกลางคัน');
    }
  }

  pause(): void {
    if (this.take?.recorder.state === 'recording') this.take.recorder.pause();
  }

  resume(): void {
    if (this.take?.recorder.state !== 'paused') return;
    this.take.drawnAt = performance.now();
    this.take.recorder.resume();
  }

  /** หยุดแล้วคืนคลิป คืน null ถ้าไม่ได้อัดอยู่หรือไม่ได้ภาพเลย */
  async stop(): Promise<Clip | null> {
    const { take } = this;
    if (!take) return null;
    this.take = null;
    this.hud.setRecording(null);
    const { recorder, picture, chunks, audio, aim } = take;
    take.unwatch();
    const poster = this.poster(picture, aim);
    if (recorder.state !== 'inactive') {
      await new Promise<void>((done) => {
        recorder.addEventListener('stop', () => done(), { once: true });
        recorder.stop();
      });
    }
    picture.end();
    audio?.end();
    for (const track of recorder.stream.getTracks()) track.stop();
    const type = (recorder.mimeType || 'video/mp4').split(';')[0]!;
    const file = new File(chunks, clipName(new Date(), type), { type });
    return file.size > 0 && take.ms > 0 ? { file, ms: take.ms, fps: (take.frames * 1000) / take.ms, poster } : null;
  }

  /** ภาพใน WebGL หายไปหลังขึ้นจอ ต้องวาดแล้วหยิบทันที */
  private poster(picture: Picture, { zoom, aim }: Take['aim']): string {
    try {
      picture.draw(performance.now(), zoom, aim);
      return Compositor.get().canvas.toDataURL('image/jpeg', 0.7);
    } catch {
      return '';
    }
  }

  /** สรุปสั้น ๆ ในหน้าพัก ผู้เล่นแคปจอมาถามได้ */
  get status(): string {
    const { take } = this;
    return take && take.ms > 0 ? `อัดคลิป ${((take.frames * 1000) / take.ms).toFixed(0)} ภาพ/วินาที ใช้ ${take.costMs.toFixed(0)} ms ต่อภาพ` : '';
  }
}
