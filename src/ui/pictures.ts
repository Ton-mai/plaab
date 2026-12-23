import * as THREE from 'three';
import { buildDrone, DRONE_COLORS } from '../drone/model';
import { SHIRTS, type Shirt } from '../core/shirts';
import type { GunView } from '../gun/view';
import { buildFigure } from '../three/figure';

export type ModePicture = 'practice' | 'drones' | 'rooms';

const players = new Map<Shirt | null, string>();

/** หุ่นใส่เสื้อสีที่เลือก สำหรับที่นั่งในห้องรอ */
export function playerPicture(gun: GunView | null, shirt: Shirt | null): string | null {
  if (!gun) return null;
  let picture = players.get(shirt);
  if (!picture) {
    const figure = buildFigure(shirt ? SHIRTS[shirt].shades[0] : '#aeb5bb', shirt === 'orange' || shirt === 'red' ? '#ffffff' : '#ff5314');
    figure.rotation.y = -0.3;
    picture = gun.photo(new THREE.Group().add(figure), [0, 0.42, 2.2], [0, 0.4, 0]);
    players.set(shirt, picture);
  }
  return picture;
}

let cached: Record<ModePicture, string> | null = null;

/** ถ่ายภาพโมเดล 3D ชุดเดียวกับในเกมมาใช้บนการ์ดโหมด ถ่ายครั้งเดียวต่อการเปิดเกม */
export function modePictures(gun: GunView | null): Record<ModePicture, string> | null {
  if (!gun || cached) return cached;
  const figure = (color: string, light: string, x: number, z: number, turn: number) => {
    const f = buildFigure(color, light);
    f.position.set(x, 0, z);
    f.rotation.y = turn;
    return f;
  };
  const group = (...parts: THREE.Object3D[]) => new THREE.Group().add(...parts);
  const drone = buildDrone(DRONE_COLORS[0]!, 1).root;
  drone.rotation.set(0.2, -0.42, 0.06);
  cached = {
    practice: gun.photo(group(figure('#e9ebee', '#ff5314', 0, 0, -0.35)), [0, 0.42, 2.3], [0, 0.38, 0]),
    drones: gun.photo(group(drone), [0, 0.12, 2.35], [0, 0, 0]),
    rooms: gun.photo(
      group(
        figure('#e9ebee', '#ff5314', -0.3, 0.1, 0.3),
        figure('#ff4d0d', '#ffffff', 0.32, 0.05, -0.3),
        figure('#3a3f45', '#ff5314', -0.86, -0.6, 0.45),
        figure('#8b939b', '#ffffff', 0.88, -0.6, -0.45),
      ),
      [0, 0.5, 2.9],
      [0, 0.37, 0],
    ),
  };
  return cached;
}
