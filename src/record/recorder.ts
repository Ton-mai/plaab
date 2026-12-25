import { CONFIG } from '../config';
import { clipName, clipSize, minutes, pickFormat } from '../core/clip';
import type { Sound } from '../fx/audio';
import type { GunView } from '../gun/view';
import { quality } from '../quality';
import type { Hud } from '../ui/hud';
import type { Overlay } from '../ui/overlay';
import { Picture } from './picture';

export interface Clip {
  file: File;
  ms: number;
  /** ภาพสุดท้ายของคลิป iPhone ไม่แสดงภาพของวิดีโอจนกว่าจะกดเล่น */
  poster: string;
}

interface Take {
  recorder: MediaRecorder;
  picture: Picture;
  chunks: Blob[];
  ms: number;
  drawnAt: number;
  /** เวลาต่อเฟรมของเกมโดยเฉลี่ย จอเริ่มช้าแล้วคลิปต้องถอยให้เกมก่อน */
  frameMs: number;
  seenAt: number;
  /** เริ่มอัดได้ตั้งแต่เวลานี้ */
  readyAt: number;
  endSound: () => void;
}

/** ปืนวาดคนละจังหวะกับเกม รอเท่านี้ให้ภาพมาครบก่อน ไม่อย่างนั้นคลิปจะขึ้นต้นด้วยจอดำหรือไม่มีปืน */
const REHEARSAL_MS = 250;

/** อัดภาพในเกมพร้อมป้ายและเสียงเกม เก็บไว้ในเครื่องเท่านั้น เริ่มอัดเมื่อผู้เล่นกดเอง ไม่ใช้ไมค์ */
export class Recorder {
  private take: Take | null = null;

  constructor(
    private readonly hud: Hud,
    private readonly overlay: Overlay,
    private readonly gun: GunView | null,
    private readonly sound: Sound,
    /** อัดครบเวลา หรือเครื่องหยุดอัดเอง */
    private readonly onCut: () => void,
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
    const picture = new Picture(this.hud, this.overlay, this.gun, size);
    const audio = this.sound.tap();
    try {
      const stream = new MediaStream([...picture.canvas.captureStream().getVideoTracks(), ...(audio?.stream.getAudioTracks() ?? [])]);
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: videoBits, audioBitsPerSecond: soundBits });
      const take: Take = { recorder, picture, chunks: [], ms: 0, drawnAt: 0, frameMs: 0, seenAt: Infinity, readyAt: performance.now() + REHEARSAL_MS, endSound: () => audio?.end() };
      recorder.addEventListener('dataavailable', ({ data }) => data.size > 0 && take.chunks.push(data));
      // เครื่องหยุดอัดเอง เช่น หน่วยความจำไม่พอ เก็บส่วนที่ได้ไว้
      for (const type of ['error', 'stop']) recorder.addEventListener(type, () => this.take === take && this.onCut());
      this.take = take;
      this.hud.setRecording(minutes(0));
      return true;
    } catch (error) {
      console.warn('อัดคลิปไม่ได้', error);
      picture.end();
      audio?.end();
      return false;
    }
  }

  /** เรียกท้ายเฟรมของเกม หลังวาดทุกอย่างแล้ว */
  frame(now: number, zoom: number, aim: number): void {
    const { take } = this;
    if (!take || take.recorder.state === 'paused') return;
    take.frameMs += (Math.min(CONFIG.graphics.hiccupMs, Math.max(0, now - take.seenAt)) - take.frameMs) * 0.04;
    take.seenAt = now;
    const gap = now - take.drawnAt;
    const { fps, lightFps } = CONFIG.clip;
    // เผื่อไว้เล็กน้อย จอ 60 ภาพต่อวินาทีจะได้ลงทุกสองเฟรมพอดี
    if (gap < 1000 / (take.frameMs > CONFIG.graphics.smoothMs ? lightFps : fps) - 5) return;
    take.drawnAt = now;
    take.picture.draw(now, zoom, aim);
    if (take.recorder.state === 'inactive') {
      if (now >= take.readyAt) this.roll(take);
      return;
    }
    const before = minutes(take.ms);
    take.ms += gap;
    const after = minutes(take.ms);
    if (after !== before) this.hud.setRecording(after);
    if (take.ms >= CONFIG.clip.maxMs) this.onCut();
  }

  private roll(take: Take): void {
    try {
      take.recorder.start(CONFIG.clip.pieceMs);
    } catch (error) {
      console.warn('อัดคลิปไม่ได้', error);
      this.onCut();
    }
  }

  pause(): void {
    if (this.take?.recorder.state === 'recording') this.take.recorder.pause();
  }

  resume(): void {
    if (this.take?.recorder.state !== 'paused') return;
    this.take.drawnAt = this.take.seenAt = performance.now();
    this.take.recorder.resume();
  }

  /** หยุดแล้วคืนคลิป คืน null ถ้าไม่ได้อัดอยู่หรือไม่ได้ภาพเลย */
  async stop(): Promise<Clip | null> {
    const { take } = this;
    if (!take) return null;
    this.take = null;
    this.hud.setRecording(null);
    const { recorder, picture, chunks, endSound } = take;
    if (recorder.state !== 'inactive') {
      await new Promise<void>((done) => {
        recorder.addEventListener('stop', () => done(), { once: true });
        recorder.stop();
      });
    }
    const poster = picture.canvas.toDataURL('image/jpeg', 0.7);
    picture.end();
    endSound();
    for (const track of recorder.stream.getTracks()) track.stop();
    const type = (recorder.mimeType || 'video/mp4').split(';')[0]!;
    const file = new File(chunks, clipName(new Date(), type), { type });
    return file.size > 0 && take.ms > 0 ? { file, ms: take.ms, poster } : null;
  }
}
