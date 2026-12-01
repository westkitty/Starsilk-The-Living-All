import type { LivingAllExtendedSystem } from './locationTypes';

export interface WitnessTarget {
  id: string;
  label: string;
  category: 'drakken' | 'zip_gate' | 'starsilk' | 'spacecraft' | 'collapse';
  priority: number;
}

/**
 * Optional intelligent observation director. Builds a prioritized list of
 * meaningful targets/events in the active location without ever taking
 * camera control unless explicitly activated by the user.
 */
export class WitnessModeDirector {
  public enabled = false;
  private cursor = 0;
  private history: string[] = [];

  public getTargets(sys: LivingAllExtendedSystem): WitnessTarget[] {
    const out: WitnessTarget[] = [];
    if (sys.locationMeta?.starCollapsed && sys.stars[0]) {
      out.push({ id: sys.stars[0].id, label: 'Black Hole Remnant', category: 'collapse', priority: 100 });
    }
    for (const e of sys.entities) {
      if (e.kind === 'drakken') {
        out.push({ id: e.id, label: `${e.name} (Operation)`, category: 'drakken', priority: 85 });
      } else {
        out.push({ id: e.id, label: e.name, category: 'spacecraft', priority: 50 });
      }
    }
    for (const g of sys.locationMeta?.zipGates || []) {
      out.push({ id: g.id, label: `${g.name} (${g.state})`, category: 'zip_gate', priority: 70 });
    }
    if (sys.locationMeta?.starsilkEnabled && sys.stars[0]) {
      out.push({ id: sys.stars[0].id, label: `${sys.stars[0].name} (Starsilk Flow)`, category: 'starsilk', priority: 60 });
    }
    return out.sort((a, b) => b.priority - a.priority);
  }

  public nextTarget(sys: LivingAllExtendedSystem): WitnessTarget | null {
    const list = this.getTargets(sys);
    if (list.length === 0) return null;
    const prev = list[this.cursor % list.length];
    if (prev) this.history.push(prev.id);
    this.cursor = (this.cursor + 1) % list.length;
    return list[this.cursor];
  }

  public previousTarget(sys: LivingAllExtendedSystem): WitnessTarget | null {
    const list = this.getTargets(sys);
    const lastId = this.history.pop();
    if (!lastId) return list[0] ?? null;
    return list.find((t) => t.id === lastId) ?? list[0] ?? null;
  }
}
