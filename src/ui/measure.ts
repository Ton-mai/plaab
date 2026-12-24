/** ขนาดของ element วัดใหม่เฉพาะตอนที่เปลี่ยน การถามทุกเฟรมบังคับให้เบราว์เซอร์จัดหน้าซ้ำ */
export class Measure {
  width = 0;
  height = 0;

  constructor(
    private readonly el: HTMLElement,
    onChange: () => void = () => {},
  ) {
    new ResizeObserver(() => {
      this.read();
      onChange();
    }).observe(el);
  }

  /** ใช้ตอนเพิ่งใส่ลงหน้าเว็บ ตัวเฝ้าขนาดจะแจ้งก็ต่อเมื่อถึงเฟรมถัดไป */
  read(): void {
    this.width = this.el.clientWidth;
    this.height = this.el.clientHeight;
  }
}
