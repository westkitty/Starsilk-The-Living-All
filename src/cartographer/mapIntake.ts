import type { PortableScenePackage, StarSystemDefinition } from '../worldbuilder/types';
import { validateScenePackage } from '../worldbuilder/starSystemSchema';
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ENTITIES,
  containsScriptLikePayload,
  sanitizeTextField,
} from './sanitize';

export interface IntakePreviewReport {
  ok: boolean;
  schema: string;
  systemId: string;
  systemName: string;
  entityCount: number;
  bodyCount: number;
  idCollision: boolean;
  warnings: string[];
  errors: string[];
  quarantined: boolean;
  stagedPackage?: PortableScenePackage;
}

export interface QuarantineRecord {
  id: string;
  receivedAt: string;
  reasons: string[];
  rawByteLength: number;
}

/**
 * C05 — Safe Map Intake & Quarantine: staged validation, size/entity limits,
 * XSS/script rejection, collision preview, and quarantine isolation so invalid
 * imports never partially overwrite valid user maps.
 */
export class MapIntakeQuarantine {
  private quarantinedRecords: QuarantineRecord[] = [];

  public listQuarantined(): QuarantineRecord[] {
    return [...this.quarantinedRecords];
  }

  public stageImport(
    raw: unknown,
    existingSystems: StarSystemDefinition[],
  ): IntakePreviewReport {
    if (!raw || typeof raw !== 'object') {
      return this.quarantine('Import payload must be a JSON object.', 0);
    }

    const serialized = JSON.stringify(raw);
    if (serialized.length > MAX_IMPORT_BYTES) {
      return this.quarantine(
        `Import payload exceeds max size (${MAX_IMPORT_BYTES} bytes).`,
        serialized.length,
      );
    }

    if (containsScriptLikePayload(serialized)) {
      return this.quarantine(
        'Import rejected: unsafe script-like payload detected.',
        serialized.length,
      );
    }

    const pkgCheck = validateScenePackage(raw);
    if (!pkgCheck.valid || !pkgCheck.pkg) {
      return this.quarantine(pkgCheck.errors.join(' | '), serialized.length, pkgCheck.errors);
    }

    const pkg = JSON.parse(serialized) as PortableScenePackage;
    if (pkg.system.entities.length > MAX_IMPORT_ENTITIES) {
      return this.quarantine(
        `System exceeds max entity limit (${MAX_IMPORT_ENTITIES}).`,
        serialized.length,
      );
    }

    const warnings: string[] = [];
    const idCollision = existingSystems.some((s) => s.id === pkg.system.id);
    if (idCollision) {
      warnings.push(`ID collision on "${pkg.system.id}" — will be remapped on commit.`);
    }
    if (pkg.system.isCanon) {
      warnings.push('Canonical flag stripped on import; imported maps enter as working drafts.');
      pkg.system.isCanon = false;
    }

    pkg.system.name = sanitizeTextField(pkg.system.name, 120) || 'Imported Map';

    return {
      ok: true,
      schema: pkg.schema,
      systemId: pkg.system.id,
      systemName: pkg.system.name,
      entityCount: pkg.system.entities.length,
      bodyCount: pkg.system.bodies.length,
      idCollision,
      warnings,
      errors: [],
      quarantined: false,
      stagedPackage: pkg,
    };
  }

  private quarantine(
    message: string,
    rawByteLength: number,
    explicitErrors?: string[],
  ): IntakePreviewReport {
    const errors = explicitErrors && explicitErrors.length > 0 ? explicitErrors : [message];
    this.quarantinedRecords.unshift({
      id: `quar_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      receivedAt: new Date().toISOString(),
      reasons: errors,
      rawByteLength,
    });
    return {
      ok: false,
      schema: 'unknown',
      systemId: '',
      systemName: '',
      entityCount: 0,
      bodyCount: 0,
      idCollision: false,
      warnings: [],
      errors,
      quarantined: true,
    };
  }
}
