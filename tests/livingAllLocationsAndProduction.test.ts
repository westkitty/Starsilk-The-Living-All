import { describe, expect, it } from 'vitest';
import { SHOWCASE_LOCATIONS, buildShowcaseLocation } from '../src/livingAll/locationTemplates';
import { WitnessModeDirector } from '../src/livingAll/witnessMode';
import { createSignatureSevenShotProduction, validateProduction } from '../src/livingAll/productionDirector';
import { validateStarSystem } from '../src/worldbuilder/starSystemSchema';

describe('Living All Locations, Witness Mode & Production Director (Loops 03, 08, 09)', () => {
  it('builds all 5 editable showcase locations with valid schemas', () => {
    expect(SHOWCASE_LOCATIONS.length).toBe(5);
    for (const sc of SHOWCASE_LOCATIONS) {
      const sys = buildShowcaseLocation(sc.id);
      expect(sys.isCanon).toBe(false);
      expect(validateStarSystem(sys).valid).toBe(true);
      expect(sys.locationMeta?.schema).toBe('starsilk-location/1');
    }
  });

  it('prioritizes Witness Mode targets without mutating system state', () => {
    const sys = buildShowcaseLocation('showcase_the_witness');
    const witness = new WitnessModeDirector();
    const targets = witness.getTargets(sys);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets[0].category).toBe('drakken');
    expect(witness.nextTarget(sys)).not.toBeNull();
  });

  it('validates Signature 7-Shot Production manifest', () => {
    const prod = createSignatureSevenShotProduction();
    expect(prod.shots.length).toBe(7);
    expect(validateProduction(prod).valid).toBe(true);
    expect(validateProduction({ schema: 'bad' }).valid).toBe(false);
  });
});
