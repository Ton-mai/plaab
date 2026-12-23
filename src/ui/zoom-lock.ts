/**
 * กันเบราว์เซอร์ซูมหน้าเว็บระหว่างเล่น คืนฟังก์ชันสำหรับเลิกกัน
 * Safari บน iPhone นับการกดยิงรัว ๆ เป็นแตะสองครั้งเพื่อซูม และนับสองนิ้ว (เล็งพร้อมยิง) เป็นการถ่างจอ
 * touch-action อย่างเดียวกันไม่อยู่ ต้องยกเลิกที่ touchstart ปุ่มในเกมใช้ pointerdown จึงยังทำงาน
 */
export function lockZoom(game: HTMLElement): () => void {
  const listeners = new AbortController();
  const options = { passive: false, signal: listeners.signal };
  const block = (e: Event) => {
    if (e.cancelable) e.preventDefault();
  };
  game.addEventListener(
    'touchstart',
    (e) => {
      // ปุ่มพักใช้ click ซึ่งจะไม่เกิดถ้ายกเลิก touchstart
      if (!(e.target as Element).closest('[data-id=pause]')) block(e);
    },
    options,
  );
  game.addEventListener('touchmove', block, options);
  game.addEventListener('dblclick', block, options);
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, block, options);

  // จำกัดสเกลไว้ที่ 1 ถ้าซูมค้างมาจากหน้าก่อน เบราว์เซอร์จะดึงกลับขนาดปกติด้วย
  const viewport = document.querySelector<HTMLMetaElement>('meta[name=viewport]')!;
  const original = viewport.content;
  viewport.content = `${original}, maximum-scale=1, user-scalable=no`;
  return () => {
    listeners.abort();
    viewport.content = original;
  };
}
