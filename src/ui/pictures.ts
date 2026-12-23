import * as THREE from 'three';
import { buildDrone, DRONE_COLORS } from '../drone/model';
import type { GunView } from '../gun/view';
import { buildFigure } from '../three/figure';

export type ModePicture = 'practice' | 'drones' | 'rooms';

/** สีประจำที่นั่งในห้อง ใช้กับหุ่นและแถบชื่อ ไม่เกี่ยวกับการระบุตัว */
export const SEATS = [
  { color: '#e9ebee', light: '#ff5314' },
  { color: '#ff4d0d', light: '#ffffff' },
  { color: '#3a3f45', light: '#ff5314' },
  { color: '#8b939b', light: '#ffffff' },
] as const;

const players: string[] = [];

/** หุ่นประจำที่นั่งในห้องรอ */
export function playerPicture(gun: GunView | null, seat: number): string | null {
  if (!gun) return null;
  const { color, light } = SEATS[seat % SEATS.length]!;
  return (players[seat] ??= (() => {
    const figure = buildFigure(color, light);
    figure.rotation.y = -0.3;
    return gun.photo(new THREE.Group().add(figure), [0, 0.42, 2.2], [0, 0.4, 0]);
  })());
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
