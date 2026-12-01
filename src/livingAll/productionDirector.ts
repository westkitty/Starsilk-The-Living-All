export type ShotAspectRatio = '16:9' | '4:3' | '9:16' | '1:1';

export interface ProductionShot {
  id: string;
  title: string;
  locationId: string;
  aspectRatio: ShotAspectRatio;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  simTimestamp: number;
  note: string;
}

export interface StarsilkProduction {
  schema: 'starsilk-production/1';
  id: string;
  title: string;
  createdAt: string;
  shots: ProductionShot[];
}

const PROD_STORAGE_KEY = 'starsilk.livingall.productions.v1';

export function createSignatureSevenShotProduction(): StarsilkProduction {
  return {
    schema: 'starsilk-production/1',
    id: 'prod_signature_7shot',
    title: 'Signature 7-Shot Starsilk Production',
    createdAt: new Date().toISOString(),
    shots: [
      { id: 's1', title: '1. Astronomical Establishing', locationId: 'showcase_the_all', aspectRatio: '16:9', position: [0, 80, 140], target: [0, 0, 0], fov: 45, simTimestamp: 0, note: 'Wide system establishing view' },
      { id: 's2', title: '2. Location Introduction', locationId: 'showcase_the_network', aspectRatio: '16:9', position: [42, 18, 52], target: [0, 0, 0], fov: 42, simTimestamp: 4, note: 'Orbital infrastructure & Zip Gate sector' },
      { id: 's3', title: '3. Active Drakken Entity', locationId: 'showcase_the_witness', aspectRatio: '16:9', position: [55, 8, 22], target: [56, 0, 0], fov: 38, simTimestamp: 8, note: '012 Vortenbray orbital operation' },
      { id: 's4', title: '4. Environmental Operation', locationId: 'showcase_the_witness', aspectRatio: '4:3', position: [46, 12, -16], target: [56, 0, 0], fov: 40, simTimestamp: 14, note: 'Crustal & atmospheric response' },
      { id: 's5', title: '5. Reverse Observation Angle', locationId: 'showcase_the_set', aspectRatio: '16:9', position: [78, 10, -24], target: [58, 0, 0], fov: 36, simTimestamp: 18, note: 'Reverse orbital perspective' },
      { id: 's6', title: '6. Starsilk Inward Flow', locationId: 'showcase_the_last_light', aspectRatio: '1:1', position: [0, 32, 48], target: [0, 0, 0], fov: 44, simTimestamp: 22, note: 'Azure barcode ribbon drifting inward' },
      { id: 's7', title: '7. Cinematic Aftermath', locationId: 'showcase_the_last_light', aspectRatio: '16:9', position: [0, 22, 65], target: [0, 0, 0], fov: 48, simTimestamp: 28, note: 'Aftermath framing' },
    ],
  };
}

export function validateProduction(raw: unknown): { valid: boolean; production?: StarsilkProduction; error?: string } {
  if (!raw || typeof raw !== 'object') return { valid: false, error: 'Production must be an object.' };
  const p = raw as Partial<StarsilkProduction>;
  if (p.schema !== 'starsilk-production/1') return { valid: false, error: 'Unsupported production schema.' };
  if (!Array.isArray(p.shots)) return { valid: false, error: 'shots must be an array.' };
  return { valid: true, production: p as StarsilkProduction };
}

export function loadProductions(): StarsilkProduction[] {
  try {
    const raw = globalThis.localStorage?.getItem(PROD_STORAGE_KEY);
    if (!raw) return [createSignatureSevenShotProduction()];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [createSignatureSevenShotProduction()];
  } catch {
    return [createSignatureSevenShotProduction()];
  }
}

export function saveProduction(prod: StarsilkProduction): void {
  try {
    const list = loadProductions().filter((p) => p.id !== prod.id);
    list.unshift(prod);
    globalThis.localStorage?.setItem(PROD_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage limits
  }
}
