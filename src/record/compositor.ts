import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { dressRenderer, surround, type Shot } from '../three/studio';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** พิกัดนับจากมุมซ้ายบนเหมือนหน้าเว็บ */
const VERTEX = 'varying vec2 at; void main() { at = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** ออกแล้วภาพซีดและมืดลง เหมือน .is-out ใน style.css */
const FADE = 'uniform float gone; vec3 fade(vec3 c) { return mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))), 0.9 * gone) * (1.0 - 0.3 * gone); }';

const CAMERA = `varying vec2 at; uniform sampler2D map; uniform vec4 box; ${FADE}
void main() { gl_FragColor = vec4(fade(texture2D(map, (at - box.xy) / box.zw).rgb), 1.0); }`;

const INK = `varying vec2 at; uniform sampler2D map; ${FADE}
void main() { vec4 c = texture2D(map, at); gl_FragColor = vec4(fade(c.rgb), c.a); }`;

/** ขอบมืดตอนเล็ง และขอบแดงตอนโดนยิง */
const SHADE = `varying vec2 at; uniform vec2 size; uniform float aim; uniform float pain;
void main() {
  float dark = 0.6 * aim * clamp((length((at - 0.5) * size) / size.y - 0.36) / 0.28, 0.0, 1.0);
  float red = pain * mix(0.35, 0.9, length(at * 2.0 - 1.0) / 1.4142);
  gl_FragColor = vec4(vec3(200.0, 20.0, 10.0) / 255.0 * red, red) + vec4(vec3(10.0, 12.0, 14.0) / 255.0 * dark, dark) * (1.0 - red);
}`;

function pass<T extends Record<string, THREE.IUniform>>(fragmentShader: string, uniforms: T, solid = false) {
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, transparent: !solid, premultipliedAlpha: true,
    blending: solid ? THREE.NoBlending : THREE.NormalBlending,
  });
  return { quad: new FullScreenQuad(material), uniforms };
}

/**
 * three.js เปิดผืนแบบโปร่งใสเสมอ แล้ว Chrome จะสลับช่วงสีหลังเฟรมแรกของคลิป ภาพทั้งคลิปเข้มกว่าจริง
 * ผืนทึบได้ช่วงสีเดียวตลอด
 */
function solidCanvas(): { canvas: HTMLCanvasElement; context: WebGL2RenderingContext } {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!context) throw new Error('ไม่มี WebGL');
  return { canvas, context };
}

/**
 * ประกอบภาพคลิปในการ์ดจอทั้งหมด
 * Safari ส่งผืน WebGL และภาพกล้องต่อให้ตัวอัดได้โดยไม่ผ่านซีพียู ถ้าใช้ผืน 2D หรือคัดลอกจาก WebGL ผืนอื่น
 * จะอ่านทุกพิกเซลกลับมาก่อนทุกเฟรม iPhone 13 เหลือไม่ถึง 20 ภาพต่อวินาที จึงวาดปืนกับโดรนซ้ำที่นี่แทนการคัดลอก
 */
export class Compositor {
  private static shared: Compositor | null = null;

  /** ใช้ตัวเดิมทุกคลิป ปืนกับโดรนจะได้ส่งให้การ์ดจอครั้งเดียว โยน error ถ้าไม่มี WebGL */
  static get(): Compositor {
    return (this.shared ??= new Compositor());
  }

  readonly canvas: HTMLCanvasElement;
  private readonly renderer = new THREE.WebGLRenderer(solidCanvas());
  private environment: THREE.Texture;
  private readonly camera = pass(CAMERA, { map: { value: null as THREE.Texture | null }, box: { value: new THREE.Vector4() }, gone: { value: 0 } }, true);
  private readonly sheet = pass(INK, { map: { value: null as THREE.Texture | null }, gone: { value: 0 } });
  private readonly shading = pass(SHADE, { size: { value: new THREE.Vector2() }, aim: { value: 0 }, pain: { value: 0 } });
  private height = 0;

  private constructor() {
    const { renderer } = this;
    dressRenderer(renderer);
    renderer.autoClear = false;
    this.canvas = renderer.domElement;
    this.environment = surround(renderer);
    this.canvas.addEventListener('webglcontextrestored', () => (this.environment = surround(renderer)));
  }

  /** เตรียมวิธีวาดของฉากเหล่านี้ไว้ก่อน เกมจะได้ไม่ค้างตอนเริ่มอัด */
  async warmUp(shots: readonly Shot[]): Promise<void> {
    await Promise.all(shots.flatMap(({ scene, camera, props }) => this.lit(scene, () => props.map((prop) => this.renderer.compileAsync(prop, camera, scene)))));
    for (const shot of shots) this.rehearse(shot);
  }

  /** วาดทุกชิ้นหนึ่งรอบก่อนเริ่มเก็บภาพ รวมของที่ยังซ่อนอยู่ เช่น ไฟแลบ ควัน และปลอกกระสุน ไม่อย่างนั้นคลิปสะดุดตอนยิงนัดแรก */
  private rehearse(shot: Shot): void {
    const changed: { thing: THREE.Object3D; visible: boolean; frustumCulled: boolean }[] = [];
    for (const prop of shot.props) {
      prop.traverse((thing) => {
        // จำนวนไฟเปลี่ยน ทุกวัสดุต้องเตรียมใหม่
        if (thing instanceof THREE.Light) return;
        changed.push({ thing, visible: thing.visible, frustumCulled: thing.frustumCulled });
        Object.assign(thing, { visible: true, frustumCulled: false });
      });
    }
    try {
      this.film(shot);
    } finally {
      for (const { thing, ...before } of changed) Object.assign(thing, before);
    }
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.height = height;
  }

  /** เริ่มเฟรมใหม่ frame คือส่วนที่เป็นภาพ นอกนั้นดำ โยน error ถ้าเครื่องยึดการ์ดจอคืน คลิปจะได้ไม่ค้างภาพเดิมไปเงียบ ๆ */
  begin(frame: Box): void {
    const { renderer } = this;
    if (renderer.getContext().isContextLost()) throw new Error('การ์ดจอหลุด');
    renderer.setScissorTest(false);
    renderer.setClearColor('#000', 1);
    renderer.clear();
    renderer.setScissor(frame.x, this.height - frame.y - frame.height, frame.width, frame.height);
    renderer.setScissorTest(true);
  }

  /** วาดลงกรอบนี้ต่อจากนี้ไป ล้นขอบคลิปได้ */
  within({ x, y, width, height }: Box): void {
    this.renderer.setViewport(x, this.height - y - height, width, height);
  }

  /** ภาพกล้อง box เป็นสัดส่วนของกรอบ */
  video(map: THREE.Texture, box: Box, gone: boolean): void {
    const { uniforms, quad } = this.camera;
    uniforms.map.value = map;
    uniforms.box.value.set(box.x, box.y, box.width, box.height);
    uniforms.gone.value = Number(gone);
    quad.render(this.renderer);
  }

  /** ป้ายและเอฟเฟกต์ที่วาดไว้บนผืน 2D */
  ink(map: THREE.Texture, gone = false): void {
    const { uniforms, quad } = this.sheet;
    uniforms.map.value = map;
    uniforms.gone.value = Number(gone);
    quad.render(this.renderer);
  }

  shade(size: { width: number; height: number }, aim: number, pain: number): void {
    if (aim <= 0 && pain <= 0) return;
    const { uniforms, quad } = this.shading;
    uniforms.size.value.set(size.width, size.height);
    uniforms.aim.value = aim;
    uniforms.pain.value = pain;
    quad.render(this.renderer);
  }

  /** ฉากเดียวกับที่เห็นบนจอ ในท่าล่าสุด */
  film({ scene, camera }: Shot): void {
    this.renderer.clearDepth();
    this.lit(scene, () => this.renderer.render(scene, camera));
  }

  /** แสงรอบตัวเป็นภาพในการ์ดจอของใครของมัน ยืมฉากมาวาดต้องเปลี่ยนเป็นของตัวเองก่อน */
  private lit<T>(scene: THREE.Scene, action: () => T): T {
    const own = scene.environment;
    scene.environment = this.environment;
    try {
      return action();
    } finally {
      scene.environment = own;
    }
  }
}
