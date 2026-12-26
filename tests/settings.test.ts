import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { CAMERA_NAMES, cameraChoices, parseSettings } from '../src/settings';

describe('parseSettings', () => {
  const defaults = { gun: 'rifle', skill: 'shield', skin: 'white', effect: 'spark', sound: true, vibrate: true, debug: false, camera: 1080, name: '', rules: { mode: 'classic', minutes: 3, teams: false }, agreed: false };
  it('ว่าง เสีย หรือผิดชนิด ใช้ค่าเริ่มต้น', () => {
    for (const raw of [null, '', '{oops', 'null', '[]', '{"skin":"toString","sound":"yes"}', '{"effect":"constructor"}', '{"camera":999}', '{"camera":"2160"}', '{"gun":"bazooka"}', '{"rules":7}', '{"skill":"fly","rules":{"mode":"zombie"}}', '{"rules":{"minutes":99,"teams":"yes"}}']) {
      expect(parseSettings(raw)).toEqual(defaults);
    }
  });
  it('อ่านค่าที่บันทึกไว้', () => {
    expect(parseSettings('{"skin":"lava","effect":"volt","sound":false}')).toEqual({ ...defaults, skin: 'lava', effect: 'volt', sound: false });
    expect(parseSettings('{"camera":2160,"gun":"sniper"}')).toMatchObject({ camera: 2160, gun: 'sniper' });
    expect(parseSettings('{"rules":{"minutes":0,"teams":true}}').rules).toEqual({ mode: 'classic', minutes: 0, teams: true });
    expect(parseSettings('{"skill":"radar","rules":{"mode":"bounty","minutes":5,"teams":true}}')).toMatchObject({ skill: 'radar', rules: { mode: 'bounty', minutes: 5, teams: true } });
  });
  it('จำว่าตกลงแล้วและจำเลนส์ที่เลือกไว้', () => {
    expect(parseSettings('{"agreed":true,"lens":"back-2"}')).toMatchObject({ agreed: true, lens: 'back-2' });
    expect(parseSettings('{"lens":null}').lens).toBeNull();
    expect(parseSettings('{"agreed":"yes","lens":5}')).toEqual(defaults);
  });
  it('จำว่า GPU ใช้ได้กับเบราว์เซอร์รุ่นไหน', () => {
    expect(parseSettings('{"gpuWorksOn":"Safari 26"}').gpuWorksOn).toBe('Safari 26');
    expect(parseSettings('{"gpuWorksOn":true}').gpuWorksOn).toBeUndefined();
  });
  it('เลือกความชัดกล้องได้ทุกขั้น iPhone ไม่มี 4K', () => {
    expect(cameraChoices('Android')).toEqual([720, 1080, 1440, 2160]);
    expect(cameraChoices('iPhone')).toEqual([720, 1080, 1440]);
    for (const [, height] of CONFIG.camera.sizes) expect(CAMERA_NAMES[height]).toBeTruthy();
  });
});
