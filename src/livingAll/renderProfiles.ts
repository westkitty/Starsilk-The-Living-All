import * as THREE from 'three';

export type LivingAllRenderProfileId =
  | 'astronomical_realism'
  | 'cinematic_contrast'
  | 'cel_shaded_starsilk'
  | 'asset_inspection'
  | 'low_resource'
  | 'hazard_orbital_ring'
  | 'hazard_defense_annex'
  | 'hazard_drowning_world'
  | 'hazard_glassfield'
  | 'hazard_nebula'
  | 'hazard_stellar_collapse'
  | 'hazard_containment_lattice'
  | 'hazard_convoy';

export interface RenderProfileSpec {
  id: LivingAllRenderProfileId;
  label: string;
  exposure: number;
  ambientIntensity: number;
  pixelRatioCap: number;
  backgroundHex: number;
}

export const RENDER_PROFILES: RenderProfileSpec[] = [
  { id: 'astronomical_realism', label: 'Astronomical Realism', exposure: 1.1, ambientIntensity: 0.45, pixelRatioCap: 2, backgroundHex: 0x03050a },
  { id: 'cinematic_contrast', label: 'Cinematic Contrast', exposure: 1.25, ambientIntensity: 0.3, pixelRatioCap: 2, backgroundHex: 0x020306 },
  { id: 'cel_shaded_starsilk', label: 'Cel-Shaded Starsilk', exposure: 1.3, ambientIntensity: 0.95, pixelRatioCap: 2, backgroundHex: 0x091122 },
  { id: 'asset_inspection', label: 'Asset Inspection', exposure: 1.15, ambientIntensity: 1.1, pixelRatioCap: 2, backgroundHex: 0x0b0f17 },
  { id: 'low_resource', label: 'Low-Resource Interactive', exposure: 1.05, ambientIntensity: 0.6, pixelRatioCap: 1, backgroundHex: 0x04060b },
  { id: 'hazard_orbital_ring', label: 'Hazard: Orbital Ring', exposure: 1.2, ambientIntensity: 0.5, pixelRatioCap: 2, backgroundHex: 0x100408 },
  { id: 'hazard_defense_annex', label: 'Hazard: Defense Annex', exposure: 1.15, ambientIntensity: 0.6, pixelRatioCap: 2, backgroundHex: 0x0a0d14 },
  { id: 'hazard_drowning_world', label: 'Hazard: Drowning World', exposure: 1.1, ambientIntensity: 0.65, pixelRatioCap: 2, backgroundHex: 0x04121c },
  { id: 'hazard_glassfield', label: 'Hazard: Glassfield', exposure: 1.28, ambientIntensity: 0.55, pixelRatioCap: 2, backgroundHex: 0x120a14 },
  { id: 'hazard_nebula', label: 'Hazard: Nebula', exposure: 1.22, ambientIntensity: 0.7, pixelRatioCap: 2, backgroundHex: 0x0e081a },
  { id: 'hazard_stellar_collapse', label: 'Hazard: Stellar Collapse', exposure: 1.35, ambientIntensity: 0.25, pixelRatioCap: 2, backgroundHex: 0x010205 },
  { id: 'hazard_containment_lattice', label: 'Hazard: Containment Lattice', exposure: 1.18, ambientIntensity: 0.65, pixelRatioCap: 2, backgroundHex: 0x041118 },
  { id: 'hazard_convoy', label: 'Hazard: Convoy', exposure: 1.12, ambientIntensity: 0.55, pixelRatioCap: 2, backgroundHex: 0x060a10 },
];

export function applyRenderProfile(
  profileId: LivingAllRenderProfileId,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  ambientLight?: THREE.AmbientLight,
): RenderProfileSpec {
  const spec = RENDER_PROFILES.find((p) => p.id === profileId) || RENDER_PROFILES[0];
  renderer.toneMappingExposure = spec.exposure;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, spec.pixelRatioCap));
  scene.background = new THREE.Color(spec.backgroundHex);
  if (ambientLight) {
    ambientLight.intensity = spec.ambientIntensity;
  }
  return spec;
}
