import * as THREE from 'three';
import { patternOf, type PatternId } from './patterns';
import type { SkinColors } from './skins';

/** ลายหนึ่งรอบกว้างกี่หน่วยของโมเดลปืน */
const SPAN: Readonly<Record<PatternId, number>> = { camo: 2.3, arctic: 2.2, carbon: 0.85, tiger: 2, circuit: 1.7, lava: 1.9 };

interface Inks {
  [name: string]: THREE.IUniform;
  gunPattern: THREE.IUniform<THREE.Texture | null>;
  gunGlow: THREE.IUniform<THREE.Texture | null>;
  gunSpan: THREE.IUniform<number>;
}

const textures = new Map<PatternId, { color: THREE.Texture; glow: THREE.Texture }>();
const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
black.needsUpdate = true;

function texturesOf(id: PatternId): { color: THREE.Texture; glow: THREE.Texture } {
  if (!textures.has(id)) {
    const { color, glow } = patternOf(id);
    const wrap = (canvas: HTMLCanvasElement) => {
      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return texture;
    };
    textures.set(id, { color: wrap(color), glow: glow ? wrap(glow) : black });
  }
  return textures.get(id)!;
}

/**
 * ชิ้นปืนมาจากหลายรูปทรง พิกัดลายของแต่ละชิ้นจึงไม่ต่อกัน
 * ฉายลายจากสามด้านตามตำแหน่งบนตัวปืนแทน ลายจะวิ่งต่อเนื่องทั้งกระบอก
 */
function project(shader: THREE.WebGLProgramParametersWithUniforms, inks: Inks): void {
  Object.assign(shader.uniforms, inks);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n#ifdef GUN_PATTERN\nvarying vec3 vGunAt;\nvarying vec3 vGunFace;\n#endif')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef GUN_PATTERN\nvGunAt = position;\nvGunFace = normal;\n#endif');
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
#ifdef GUN_PATTERN
varying vec3 vGunAt;
varying vec3 vGunFace;
uniform sampler2D gunPattern;
uniform sampler2D gunGlow;
uniform float gunSpan;
vec3 gunInk(sampler2D ink) {
  vec3 side = pow(abs(normalize(vGunFace)), vec3(8.0));
  side /= side.x + side.y + side.z;
  vec3 at = vGunAt / gunSpan;
  return texture2D(ink, at.xy).rgb * side.z + texture2D(ink, at.xz).rgb * side.y + texture2D(ink, at.zy).rgb * side.x;
}
#endif`,
    )
    .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef GUN_PATTERN\ndiffuseColor.rgb *= gunInk(gunPattern);\n#endif')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef GUN_PATTERN\ntotalEmissiveRadiance += gunInk(gunGlow) * 1.15;\n#endif');
}

/** ใส่สีและลายให้เปลือกปืน base คือผิวพลาสติกเดิมของปืนกระบอกนั้น */
export function finish(shell: THREE.MeshPhysicalMaterial, { shell: color, metal, gloss, pattern }: SkinColors, base: { roughness: number; clearcoat: number }): void {
  shell.color.set(pattern ? '#ffffff' : color);
  shell.metalness = metal ? 0.8 : 0;
  shell.roughness = metal ? 0.34 : gloss ? 0.32 : base.roughness;
  shell.clearcoat = gloss ? 0.9 : base.clearcoat;
  const inks = (shell.userData.inks ??= { gunPattern: { value: null }, gunGlow: { value: null }, gunSpan: { value: 1 } }) as Inks;
  if (pattern) {
    const { color: ink, glow } = texturesOf(pattern);
    inks.gunPattern.value = ink;
    inks.gunGlow.value = glow;
    inks.gunSpan.value = SPAN[pattern];
    shell.onBeforeCompile = (shader) => project(shader, inks);
    shell.customProgramCacheKey = () => 'gun-pattern';
  }
  const had = 'GUN_PATTERN' in (shell.defines ?? {});
  if (had === Boolean(pattern)) return;
  if (pattern) (shell.defines ??= {}).GUN_PATTERN = '';
  else delete shell.defines!.GUN_PATTERN;
  shell.needsUpdate = true;
}
