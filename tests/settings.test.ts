import { describe, expect, it } from 'vitest';
import { parseSettings } from '../src/settings';

describe('parseSettings', () => {
  const defaults = { skin: 'white', sound: true, vibrate: true, debug: false, name: '' };
  it('ว่าง เสีย หรือผิดชนิด ใช้ค่าเริ่มต้น', () => {
    for (const raw of [null, '', '{oops', 'null', '[]', '{"skin":"toString","sound":"yes"}']) {
      expect(parseSettings(raw)).toEqual(defaults);
    }
  });
  it('อ่านค่าที่บันทึกไว้', () => {
    expect(parseSettings('{"skin":"black","sound":false}')).toEqual({ ...defaults, skin: 'black', sound: false });
  });
});
