import * as THREE from 'three';
import { buildDrone, buildWaveDrone, DRONE_COLORS } from '../drone/model';
import type { GunView } from '../gun/view';
import { buildFigure } from '../three/figure';
import { buildFirstAid } from '../three/first-aid';

export type ModePicture = 'rooms' | 'waves' | 'drones' | 'practice';

/** สีประจำที่นั่งในห้อง ใช้กับหุ่นและแถบชื่อ ไม่เกี่ยวกับการระบุตัว */
export const SEATS = [
  { color: '#e9ebee', light: '#ff5314' },
  { color: '#ff4d0d', light: '#ffffff' },
  { color: '#3a3f45', light: '#ff5314' },
  { color: '#8b939b', light: '#ffffff' },
] as const;

/** สองทีม ใช้สีของที่นั่งไหน */
export const TEAMS = [
  { name: 'ทีมส้ม', seat: 1 },
  { name: 'ทีมดำ', seat: 2 },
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

/** เครื่องที่แสดง 3D ไม่ได้ ใช้ภาพนี้แทน */
const PLAIN_KIT = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><path fill="#f1f3f5" stroke="#15181b" stroke-width="8" d="M80 30h170v110l-30 30H50V60z"/><path fill="#ff4d0d" d="M105 55h90v90h-90z"/><path fill="#fff" d="M140 68h20v22h22v20h-22v22h-20v-22h-22V90h22z"/></svg>')}`;

let kit: { image: HTMLImageElement; fill: number } | null = null;

/** ภาพกล่องยา fill คือกล่องกว้างกี่ส่วนของภาพ */
export function kitPicture(gun: GunView | null): { image: HTMLImageElement; fill: number } {
  if (kit) return kit;
  const image = new Image();
  if (gun) {
    const model = buildFirstAid();
    model.rotation.set(0.16, -0.42, 0);
    image.src = gun.photo(new THREE.Group().add(model), [0, 0.05, 2.35], [0, 0.04, 0]);
  } else image.src = PLAIN_KIT;
  return (kit = { image, fill: gun ? 0.6 : 0.67 });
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
  const hover = (drone: THREE.Object3D, scale: number, at: [number, number, number], turn: number) => {
    drone.position.set(...at);
    drone.rotation.set(0.2, turn, 0.06);
    drone.scale.setScalar(scale);
    return drone;
  };
  cached = {
    practice: gun.photo(group(figure('#e9ebee', '#ff5314', 0, 0, -0.35)), [0, 0.42, 2.3], [0, 0.38, 0]),
    drones: gun.photo(group(hover(buildDrone(DRONE_COLORS[0]!, 1).root, 1, [0, 0, 0], -0.42)), [0, 0.12, 2.35], [0, 0, 0]),
    waves: gun.photo(
      group(
        hover(buildWaveDrone('boss').root, 1.15, [0, 0.02, 0], -0.16),
        hover(buildWaveDrone('swift').root, 0.62, [-0.78, -0.3, 0.1], 0.35),
        hover(buildWaveDrone('scout').root, 0.62, [0.8, -0.28, 0], -0.5),
      ),
      [0, 0.1, 2.9],
      [0, -0.03, 0],
    ),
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
