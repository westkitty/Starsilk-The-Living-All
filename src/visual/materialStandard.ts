import * as THREE from 'three';

/**
 * Starsilk material standard (Visual Proposal #1).
 *
 * Every creature surface belongs to one of four families with physically sensible
 * roughness/metalness/reflection ranges, so a Drakken looks like the same matter in the
 * canon simulator, the Worldbuilder and DRAXIS. Authored colours are never replaced;
 * values are clamped into the family's range. Emissive channels become "functional
 * emitters" whose intensity follows activity (idle breathing → action surge).
 */

export type MaterialFamily = 'carapace' | 'crystal' | 'membrane' | 'machine';

interface FamilySpec {
  roughness: [number, number];
  metalness: [number, number];
  envMapIntensity: number;
}

export const MATERIAL_FAMILIES: Record<MaterialFamily, FamilySpec> = {
  carapace: { roughness: [0.42, 0.86], metalness: [0.0, 0.35], envMapIntensity: 0.45 },
  crystal: { roughness: [0.06, 0.32], metalness: [0.0, 0.2], envMapIntensity: 1.0 },
  membrane: { roughness: [0.5, 0.82], metalness: [0.0, 0.12], envMapIntensity: 0.3 },
  machine: { roughness: [0.28, 0.6], metalness: [0.45, 0.9], envMapIntensity: 0.75 },
};

const FAMILY_BY_DRAKKEN_FAMILY: Record<string, MaterialFamily> = {
  ORIGIN: 'membrane',
  'CRUST-BINDER': 'carapace',
  'ATMOS-ENGINE': 'membrane',
  SEEDCARRIER: 'membrane',
  FLUXBORNE: 'crystal',
  'ORBITAL-WYRM': 'crystal',
  CIVIFORMER: 'machine',
  'NOOSPHERE-CANTOR': 'crystal',
  'GLITCH-TOUCHED': 'machine',
};

export function materialFamilyFor(drakkenFamily: string | undefined, materialsText = ''): MaterialFamily {
  const t = materialsText.toLowerCase();
  if (/crystal|glass|vitreous|prism/.test(t) && !drakkenFamily) return 'crystal';
  if (drakkenFamily && FAMILY_BY_DRAKKEN_FAMILY[drakkenFamily]) return FAMILY_BY_DRAKKEN_FAMILY[drakkenFamily];
  if (/metal|plating|machine|industrial/.test(t)) return 'machine';
  if (/membrane|organic|biomass|spore/.test(t)) return 'membrane';
  return 'carapace';
}

/** Materials whose emissive colour marks them as functional emitters. */
export interface EmissiveChannel {
  material: THREE.MeshStandardMaterial;
  base: number;
  phase: number;
}

const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));

/**
 * Applies the family ranges to every Standard/Physical material in `root` and returns the
 * emissive channels for activity-driven animation. Idempotent per material.
 */
export function applyMaterialStandard(root: THREE.Object3D, family: MaterialFamily): EmissiveChannel[] {
  const spec = MATERIAL_FAMILIES[family];
  const channels: EmissiveChannel[] = [];
  const seen = new Set<THREE.Material>();
  let index = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const m = mat as THREE.MeshStandardMaterial;
      if (!m.isMeshStandardMaterial || seen.has(m)) continue;
      seen.add(m);
      if (!m.userData.ssFamily) {
        m.userData.ssFamily = family;
        m.roughness = clamp(m.roughness, spec.roughness);
        m.metalness = clamp(m.metalness, spec.metalness);
        m.envMapIntensity = spec.envMapIntensity;
        if (m.userData.ssEmissiveBase === undefined) m.userData.ssEmissiveBase = m.emissiveIntensity;
      }
      const hasEmissive = m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0.02;
      if (hasEmissive) {
        channels.push({ material: m, base: m.userData.ssEmissiveBase ?? m.emissiveIntensity, phase: (index++ * 1.618) % (Math.PI * 2) });
      }
    }
  });
  return channels;
}

/**
 * Activity 0 (dormant) → 1 (full action). Idle emitters breathe slowly; active ones surge
 * with a faster, phase-offset pulse so energy appears to travel through the body.
 */
export function updateEmissiveActivity(channels: EmissiveChannel[], activity: number, time: number): void {
  const a = Math.min(1, Math.max(0, activity));
  const rate = 0.6 + a * 2.6;
  for (const ch of channels) {
    const pulse = 0.5 + 0.5 * Math.sin(time * rate + ch.phase);
    ch.material.emissiveIntensity = ch.base * (0.55 + a * 0.9 + pulse * (0.12 + a * 0.35));
  }
}
