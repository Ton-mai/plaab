/** ขนาดของ element วัดใหม่เฉพาะตอนที่เปลี่ยน การถามทุกเฟรมบังคับให้เบราว์เซอร์จัดหน้าซ้ำ */
export class Measure {
  width = 0;
  height = 0;

  private readonly watcher: ResizeObserver;

  constructor(
    private readonly el: HTMLElement,
    onChange: () => void = () => {},
  ) {
    this.watcher = new ResizeObserver(() => {
      this.read();
      onChange();
    });
    this.watcher.observe(el);
  }

  end(): void {
    this.watcher.disconnect();
  }

  /** ใช้ตอนเพิ่งใส่ลงหน้าเว็บ ตัวเฝ้าขนาดจะแจ้งก็ต่อเมื่อถึงเฟรมถัดไป */
  read(): void {
    this.width = this.el.clientWidth;
    this.height = this.el.clientHeight;
  }
}
