export interface ExtensionEntityCategory {
  id: string;
  label: string;
  defaultScale: number;
  baseKind: 'platform' | 'spacecraft' | 'drakken';
  accentHex: string;
}

export interface ExtensionLensPreset {
  id: string;
  label: string;
  visibleLayerIds: string[];
}

export interface DeclarativeExtensionPackage {
  schema: 'starsilk-extension/1';
  id: string;
  name: string;
  version: string;
  entityCategories: ExtensionEntityCategory[];
  lensPresets?: ExtensionLensPreset[];
}

/**
 * Validated declarative extension registry (R15): introduces new entity categories
 * and lens presets from JSON packages without modifying TypeScript code.
 */
export class DeclarativeExtensionRegistry {
  private packages: DeclarativeExtensionPackage[] = [];

  public registerPackage(raw: unknown): { ok: boolean; errors: string[]; pkg?: DeclarativeExtensionPackage } {
    const errors: string[] = [];
    if (!raw || typeof raw !== 'object') {
      return { ok: false, errors: ['Extension package must be a JSON object.'] };
    }
    const obj = raw as Partial<DeclarativeExtensionPackage>;
    if (obj.schema !== 'starsilk-extension/1') {
      errors.push(`Unsupported extension schema: ${String(obj.schema)}`);
    }
    if (!obj.id || typeof obj.id !== 'string') errors.push('Extension missing id.');
    if (!obj.name || typeof obj.name !== 'string') errors.push('Extension missing name.');
    if (!Array.isArray(obj.entityCategories)) errors.push('entityCategories must be an array.');

    if (errors.length > 0) return { ok: false, errors };

    for (const cat of obj.entityCategories!) {
      if (!cat.id || !cat.label || !Number.isFinite(cat.defaultScale) || cat.defaultScale <= 0) {
        errors.push(`Invalid entity category definition: ${String(cat?.id)}`);
      }
    }
    if (errors.length > 0) return { ok: false, errors };

    const pkg = obj as DeclarativeExtensionPackage;
    this.packages = this.packages.filter((p) => p.id !== pkg.id);
    this.packages.push(pkg);
    return { ok: true, errors: [], pkg };
  }

  public listCategories(): ExtensionEntityCategory[] {
    return this.packages.flatMap((p) => p.entityCategories);
  }

  public listPackages(): DeclarativeExtensionPackage[] {
    return [...this.packages];
  }
}
