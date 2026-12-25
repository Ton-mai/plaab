/**
 * กันเบราว์เซอร์ซูมหน้าเว็บระหว่างเล่น คืนฟังก์ชันสำหรับเลิกกัน
 * Safari บน iPhone นับการกดยิงรัว ๆ เป็นแตะสองครั้งเพื่อซูม และนับสองนิ้ว (เล็งพร้อมยิง) เป็นการถ่างจอ
 * touch-action อย่างเดียวกันไม่อยู่ ต้องยกเลิกที่ touchstart นิ้วแตะแล้วจึงไม่เกิด click ปุ่มในเกมต้องใช้ pointerdown หรือ onTap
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

/** แตะปุ่มในเกม ใช้แทน click ซึ่ง lockZoom ตัดทิ้ง และกดได้แม้อีกนิ้วยิงหรือเล็งค้างอยู่ */
export function onTap(button: HTMLElement, action: () => void): void {
  button.addEventListener('pointerup', (e) => {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    // เลื่อนนิ้วออกจากปุ่มก่อนยก คือเปลี่ยนใจ
    if (e.button === 0 && e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom) action();
  });
  // กดจากแป้นพิมพ์มีแค่ click
  button.addEventListener('click', (e) => {
    if (e.detail === 0) action();
  });
}
