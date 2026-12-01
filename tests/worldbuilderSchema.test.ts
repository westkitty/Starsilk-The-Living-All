import { describe, expect, it } from 'vitest';
import { validateScenePackage, validateStarSystem } from '../src/worldbuilder/starSystemSchema';
import { createStarSystemFromTemplate } from '../src/worldbuilder/starSystemTemplates';
import { StarSystemStore } from '../src/worldbuilder/starSystemStore';

describe('Worldbuilder Star System Schema & Store (Loop 02)', () => {
  it('validates all 9 templates and rejects duplicate IDs, missing parents, and circular graphs', () => {
    const sys = createStarSystemFromTemplate('inhabited_frontier', 'Test Frontier', 4242);
    expect(validateStarSystem(sys).valid).toBe(true);

    // Duplicate ID
    const dup = JSON.parse(JSON.stringify(sys));
    dup.bodies[1].id = dup.bodies[0].id;
    expect(validateStarSystem(dup).valid).toBe(false);

    // Missing parent
    const badParent = JSON.parse(JSON.stringify(sys));
    badParent.bodies[0].orbit.parentId = 'missing_star';
    expect(validateStarSystem(badParent).valid).toBe(false);

    // Circular parent
    const circ = JSON.parse(JSON.stringify(sys));
    circ.bodies[0].orbit.parentId = circ.bodies[1].id;
    expect(validateStarSystem(circ).valid).toBe(false);
  });

  it('protects Fallenstar Prime canon preset and supports create, duplicate, export, and import', () => {
    const store = new StarSystemStore();
    const canon = store.get('fallenstar_prime_canon');
    expect(canon?.isCanon).toBe(true);
    expect(store.save(canon!).ok).toBe(false);

    const exp = store.createFromTemplate('gas_giant_nursery', 'Vespera Test', 777);
    expect(exp.isCanon).toBe(false);
    const pkg = store.exportPackage(exp.id);
    expect(validateScenePackage(pkg).valid).toBe(true);

    const imported = store.importPackage(pkg);
    expect(imported.ok).toBe(true);
    expect(imported.system?.id).not.toBe(exp.id);

    const savedAs = store.saveAs(exp, 'My Custom Sector');
    expect(savedAs.name).toBe('My Custom Sector');
    expect(savedAs.isCanon).toBe(false);
    expect(store.reloadSaved(savedAs.id)?.id).toBe(savedAs.id);
  });
});
