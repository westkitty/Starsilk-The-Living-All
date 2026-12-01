import type { PortableScenePackage, StarSystemDefinition } from './types';
import { validateScenePackage, validateStarSystem } from './starSystemSchema';
import { createStarSystemFromTemplate, type StarSystemTemplateId } from './starSystemTemplates';
import { SHOWCASE_LOCATIONS, buildShowcaseLocation } from '../livingAll/locationTemplates';
import { deleteSystemFromVault, loadAllSystemsFromVault, saveSystemToVault } from '../livingAll/indexedDbVault';

const STORAGE_KEY = 'starsilk.worldbuilder.systems.v1';
const TOMBSTONE_KEY = 'starsilk.worldbuilder.deleted.v1';

export type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'failed' | 'recovery_required';

export class StarSystemStore {
  private systems: StarSystemDefinition[] = [];
  private deletedIds = new Set<string>();
  private saveState: SaveState = 'clean';
  private lastError: string | null = null;
  private onSaveStateChange?: (state: SaveState, err: string | null) => void;

  constructor(onSaveStateChange?: (state: SaveState, err: string | null) => void) {
    this.onSaveStateChange = onSaveStateChange;
    this.loadTombstones();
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

  public getSaveState(): SaveState {
    return this.saveState;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public markDirty(): void {
    this.setSaveState('dirty', null);
  }

  private setSaveState(state: SaveState, err: string | null): void {
    this.saveState = state;
    this.lastError = err;
    this.onSaveStateChange?.(state, err);
  }

  private async hydrateFromVault(): Promise<void> {
    const vaulted = await loadAllSystemsFromVault();
    let changed = false;
    for (const s of vaulted) {
      // Never resurrect deleted systems or overwrite canon
      if (this.deletedIds.has(s.id)) continue;
      if (s.id === 'fallenstar_prime_canon' || s.isCanon) continue;
      if (!validateStarSystem(s).valid) continue;

      const existingIdx = this.systems.findIndex((x) => x.id === s.id);
      if (existingIdx < 0) {
        this.systems.push(s);
        changed = true;
      } else {
        const existingTs = Date.parse(this.systems[existingIdx].updatedAt || '') || 0;
        const vaultTs = Date.parse(s.updatedAt || '') || 0;
        // Only adopt vault record if strictly newer than local record
        if (vaultTs > existingTs) {
          this.systems[existingIdx] = s;
          changed = true;
        }
      }
    }
    if (changed) {
      this.persist();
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
    sys.isCanon = false;
    this.deletedIds.delete(sys.id);
    this.systems.push(sys);
    this.persist();
    void this.persistToVaultWithStatus(sys);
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
    this.deletedIds.delete(copy.id);
    this.systems.push(copy);
    this.persist();
    void this.persistToVaultWithStatus(copy);
    return copy;
  }

  public saveAs(source: StarSystemDefinition, newName: string): StarSystemDefinition {
    const copy: StarSystemDefinition = JSON.parse(JSON.stringify(source));
    copy.id = `sys_saved_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    copy.name = newName.trim() || `${source.name} (Saved)`;
    copy.isCanon = false;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    this.deletedIds.delete(copy.id);
    this.systems.push(copy);
    this.persist();
    void this.persistToVaultWithStatus(copy);
    return copy;
  }

  public reloadSaved(id: string): StarSystemDefinition | null {
    this.loadFromStorage();
    return this.get(id) ?? null;
  }

  public save(system: StarSystemDefinition): { ok: boolean; errors?: string[] } {
    if (system.isCanon) {
      const msg = 'Canonical systems are immutable. Create a Living Map Fork or Save As to edit.';
      this.setSaveState('failed', msg);
      return { ok: false, errors: [msg] };
    }
    const res = validateStarSystem(system);
    if (!res.valid) {
      this.setSaveState('failed', res.errors[0] || 'Validation failed');
      return { ok: false, errors: res.errors };
    }
    system.updatedAt = new Date().toISOString();
    const idx = this.systems.findIndex((s) => s.id === system.id);
    if (idx >= 0) this.systems[idx] = system;
    else this.systems.push(system);

    this.setSaveState('saving', null);
    const localRes = this.persist();
    if (!localRes.ok) {
      this.setSaveState('failed', localRes.error || 'Local storage write failed');
      return { ok: false, errors: [localRes.error || 'Local storage write failed'] };
    }
    void this.persistToVaultWithStatus(system);
    return { ok: true };
  }

  public rename(id: string, name: string): boolean {
    const sys = this.get(id);
    if (!sys || sys.isCanon) return false;
    sys.name = name.trim() || sys.name;
    sys.updatedAt = new Date().toISOString();
    this.persist();
    void this.persistToVaultWithStatus(sys);
    return true;
  }

  public remove(id: string): boolean {
    const sys = this.get(id);
    if (!sys || sys.isCanon) return false;
    this.systems = this.systems.filter((s) => s.id !== id);
    this.deletedIds.add(id);
    this.persistTombstones();
    this.persist();
    void deleteSystemFromVault(id);
    return true;
  }

  public resetToPreset(id: string): StarSystemDefinition | null {
    const sys = this.get(id);
    if (!sys || sys.isCanon) return null;
    const fresh = createStarSystemFromTemplate(sys.templateId as StarSystemTemplateId, sys.name, sys.seed);
    fresh.id = sys.id;
    fresh.isCanon = false;
    const idx = this.systems.findIndex((s) => s.id === id);
    if (idx >= 0) this.systems[idx] = fresh;
    this.persist();
    void this.persistToVaultWithStatus(fresh);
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
    this.deletedIds.delete(sys.id);
    this.systems.push(sys);
    this.persist();
    void this.persistToVaultWithStatus(sys);
    return { ok: true, system: sys, errors: [] };
  }

  private async persistToVaultWithStatus(sys: StarSystemDefinition): Promise<void> {
    const ok = await saveSystemToVault(sys);
    if (ok) {
      this.setSaveState('saved', null);
    } else if (this.saveState !== 'failed') {
      // localStorage succeeded even if IndexedDB was unavailable
      this.setSaveState('saved', null);
    }
  }

  private loadTombstones(): void {
    try {
      const raw = globalThis.localStorage?.getItem(TOMBSTONE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.deletedIds = new Set(parsed.filter((x) => typeof x === 'string'));
        }
      }
    } catch {
      this.deletedIds = new Set();
    }
  }

  private persistTombstones(): void {
    try {
      globalThis.localStorage?.setItem(TOMBSTONE_KEY, JSON.stringify(Array.from(this.deletedIds)));
    } catch {
      // Ignore quota errors on tombstone list
    }
  }

  private loadFromStorage(): void {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.systems = parsed.filter(
          (s) => validateStarSystem(s).valid && !this.deletedIds.has(s.id),
        );
      }
    } catch {
      this.setSaveState('recovery_required', 'Saved workspace index could not be parsed.');
    }
  }

  private persist(): { ok: boolean; error?: string } {
    try {
      const payload = JSON.stringify(this.systems.filter((s) => !s.isCanon || s.id === 'fallenstar_prime_canon'));
      globalThis.localStorage?.setItem(STORAGE_KEY, payload);
      this.setSaveState('saved', null);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Storage quota exceeded';
      this.setSaveState('failed', msg);
      return { ok: false, error: msg };
    }
  }
}
