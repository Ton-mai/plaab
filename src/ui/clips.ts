import { CONFIG } from '../config';
import { minutes } from '../core/clip';
import type { Clip } from '../record/recorder';
import { openDialog } from './screens';

/** iPhone เซฟวิดีโอลงแอปรูปภาพได้ทางหน้าต่างแชร์เท่านั้น */
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** คลิปที่อัดแล้วแต่ยังไม่ได้บันทึก อยู่ในหน่วยความจำของหน้าเว็บนี้ ปิดเกมแล้วหาย */
export class Clips {
  private kept: Clip[] = [];
  private dialog: HTMLDialogElement | null = null;

  get count(): number {
    return this.kept.length;
  }

  add(clip: Clip): void {
    this.kept = [...this.kept, clip].slice(-CONFIG.clip.keep);
  }

  /** เปิดคลิปล่าสุดให้ดูและบันทึก ปิดไปเฉย ๆ คลิปยังอยู่ คืน null ถ้าไม่มีอะไรให้เปิด */
  show(onClose: () => void = () => {}): HTMLDialogElement | null {
    const clip = this.kept.at(-1);
    if (!clip || this.dialog?.isConnected) return null;
    const { file, ms, fps, poster } = clip;
    const url = URL.createObjectURL(file);
    let saved = false;
    let sure = false;

    const body = document.createElement('div');
    body.className = 'clip';
    body.innerHTML = `<video controls playsinline preload="metadata"></video>
      <div class="clip-side">
        <p>ยาว <span>${minutes(ms)}</span> นาที ขนาด ${Math.max(1, Math.round(file.size / 1e6))} MB<br>${fps.toFixed(0)} ภาพต่อวินาที</p>
        <p class="small" role="status">ถามเพื่อนที่อยู่ในคลิปก่อนส่งต่อ</p>
        <button class="main-button" data-id="save" type="button">บันทึกลงเครื่อง</button>
        <button class="small-button" data-id="send" type="button">ส่งให้เพื่อน</button>
        <button class="text-button" data-id="drop" type="button">ลบทิ้ง</button>
      </div>`;
    const video = body.querySelector('video')!;
    // เครื่องช้าใช้เวลาเริ่มอัด ไฟล์จริงจึงอาจสั้นกว่าที่นับได้ บางเบราว์เซอร์ไม่บอกความยาว
    video.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(video.duration)) body.querySelector('.clip-side span')!.textContent = minutes(video.duration * 1000);
    });
    video.poster = poster;
    video.src = url;
    const status = body.querySelector('[role=status]')!;
    const [save, send, drop] = ['save', 'send', 'drop'].map((id) => body.querySelector<HTMLButtonElement>(`[data-id=${id}]`)!) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    const shareable = navigator.canShare?.({ files: [file] }) === true;
    // บน iPhone หน้าต่างแชร์ทำได้ทั้งบันทึกและส่งต่อ ปุ่มเดียวพอ
    send.hidden = !shareable || APPLE;
    if (shareable && APPLE) save.textContent = 'บันทึกหรือส่งต่อ';

    const done = (text: string) => {
      saved = true;
      status.textContent = text;
      drop.textContent = 'เสร็จแล้ว';
    };
    const download = () => {
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      done('บันทึกแล้ว อยู่ในโฟลเดอร์ดาวน์โหลด');
    };
    const share = async () => {
      try {
        await navigator.share({ files: [file] });
        done('เรียบร้อย');
      } catch (error) {
        // กดปิดหน้าต่างแชร์เอง ไม่ใช่ปัญหา
        if ((error as Error).name === 'AbortError') return;
        console.warn('แชร์คลิปไม่ได้', error);
        download();
      }
    };
    save.addEventListener('click', () => (shareable && APPLE ? void share() : download()));
    send.addEventListener('click', () => void share());

    const dialog = openDialog('คลิปที่อัดไว้', body, null);
    dialog.classList.add('clip-sheet');
    this.dialog = dialog;
    drop.addEventListener('click', () => {
      if (!saved && !sure) {
        sure = true;
        drop.textContent = 'แตะอีกครั้งเพื่อลบ';
        return;
      }
      saved = true;
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      URL.revokeObjectURL(url);
      this.dialog = null;
      if (saved) this.kept = this.kept.filter((other) => other !== clip);
      // ยังมีคลิปก่อนหน้านี้ที่ไม่ได้บันทึก
      if (!saved || !this.show(onClose)) onClose();
    });
    return dialog;
  }
}
