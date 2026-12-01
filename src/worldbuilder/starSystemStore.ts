import type { PortableScenePackage, StarSystemDefinition } from './types';
import { validateScenePackage, validateStarSystem } from './starSystemSchema';
import { createStarSystemFromTemplate, type StarSystemTemplateId } from './starSystemTemplates';
import { SHOWCASE_LOCATIONS, buildShowcaseLocation } from '../livingAll/locationTemplates';
import { deleteSystemFromVault, loadAllSystemsFromVault, saveSystemToVault } from '../livingAll/indexedDbVault';

const STORAGE_KEY = 'starsilk.worldbuilder.systems.v1';

export class StarSystemStore {
  private systems: StarSystemDefinition[] = [];

  constructor() {
    this.loadFromStorage();
    if (!this.systems.some((s) => s.id === 'fallenstar_prime_canon')) {
      this.systems.unshift(createStarSystemFromTemplate('fallenstar_prime_canon'));
    }
    for (const sc of SHOWCASE_LOCATIONS) {
      if (!this.systems.some((s) => s.id === sc.id)) {
        this.systems.push(buildShowcaseLocation(sc.id));
      }
    }
    void this.hydrateFromVault();
  }

  private async hydrateFromVault(): Promise<void> {
    const vaulted = await loadAllSystemsFromVault();
    for (const s of vaulted) {
      if (validateStarSystem(s).valid && !this.systems.some((x) => x.id === s.id)) {
        this.systems.push(s);
      }
    }
  }

  public list(): StarSystemDefinition[] {
    return this.systems;
  }

  public get(id: string): StarSystemDefinition | undefined {
    return this.systems.find((s) => s.id === id);
  }

  public createFromTemplate(templateId: StarSystemTemplateId, name?: string, seed?: number): StarSystemDefinition {
    const sys = createStarSystemFromTemplate(templateId, name, seed);
    this.systems.push(sys);
    this.persist();
    return sys;
  }

  public duplicate(sourceId: string, newName?: string): StarSystemDefinition | null {
    const src = this.get(sourceId);
    if (!src) return null;
    const copy: StarSystemDefinition = JSON.parse(JSON.stringify(src));
    copy.id = `sys_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    copy.name = newName || `${src.name} (Working Copy)`;
    copy.isCanon = false;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    this.systems.push(copy);
    this.persist();
    return copy;
  }

  public saveAs(source: StarSystemDefinition, newName: string): StarSystemDefinition {
    const copy: StarSystemDefinition = JSON.parse(JSON.stringify(source));
    copy.id = `sys_saved_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    copy.name = newName.trim() || `${source.name} (Saved)`;
    copy.isCanon = false;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    this.systems.push(copy);
    this.persist();
    void saveSystemToVault(copy);
    return copy;
  }

  public reloadSaved(id: string): StarSystemDefinition | null {
    this.loadFromStorage();
    return this.get(id) ?? null;
  }

  public save(system: StarSystemDefinition): { ok: boolean; errors?: string[] } {
    if (system.isCanon && system.id === 'fallenstar_prime_canon') {
      return { ok: false, errors: ['Canonical Fallenstar Prime preset is protected. Duplicate it first to edit.'] };
    }
    const res = validateStarSystem(system);
    if (!res.valid) return { ok: false, errors: res.errors };
    system.updatedAt = new Date().toISOString();
    const idx = this.systems.findIndex((s) => s.id === system.id);
    if (idx >= 0) this.systems[idx] = system;
    else this.systems.push(system);
    this.persist();
    void saveSystemToVault(system);
    return { ok: true };
  }

  public rename(id: string, name: string): boolean {
    const sys = this.get(id);
    if (!sys || sys.isCanon) return false;
    sys.name = name.trim() || sys.name;
    sys.updatedAt = new Date().toISOString();
    this.persist();
    return true;
  }

  public remove(id: string): boolean {
    const sys = this.get(id);
    if (!sys || sys.isCanon) return false;
    this.systems = this.systems.filter((s) => s.id !== id);
    this.persist();
    void deleteSystemFromVault(id);
    return true;
  }

  public resetToPreset(id: string): StarSystemDefinition | null {
    const sys = this.get(id);
    if (!sys) return null;
    const fresh = createStarSystemFromTemplate(sys.templateId as StarSystemTemplateId, sys.name, sys.seed);
    fresh.id = sys.id;
    const idx = this.systems.findIndex((s) => s.id === id);
    if (idx >= 0) this.systems[idx] = fresh;
    this.persist();
    return fresh;
  }

  public exportPackage(id: string): PortableScenePackage | null {
    const sys = this.get(id);
    if (!sys) return null;
    return {
      schema: 'starsilk-scene-package/1',
      exportedAt: new Date().toISOString(),
      system: JSON.parse(JSON.stringify(sys)),
    };
  }

  public importPackage(raw: unknown): { ok: boolean; system?: StarSystemDefinition; errors: string[] } {
    const res = validateScenePackage(raw);
    if (!res.valid || !res.pkg) {
      return { ok: false, errors: res.errors };
    }
    const sys: StarSystemDefinition = JSON.parse(JSON.stringify(res.pkg.system));
    sys.isCanon = false;
    // Resolve ID collision safely without overwriting existing user work
    if (this.get(sys.id)) {
      sys.id = `${sys.id}_imp_${Date.now()}`;
      sys.name = `${sys.name} (Imported)`;
    }
    this.systems.push(sys);
    this.persist();
    return { ok: true, system: sys, errors: [] };
  }

  private loadFromStorage(): void {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.systems = parsed.filter((s) => validateStarSystem(s).valid);
      }
    } catch {
      this.systems = [];
    }
  }

  private persist(): void {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(this.systems));
    } catch {
      // Ignore storage quota errors
    }
  }
}
