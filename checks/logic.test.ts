// Pure-logic checks: scene journey integrity, nav targets, reserve
// details, and that every referenced photo exists. No DOM needed.
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SCENES,
  NAV_LINKS,
  RESERVE_SPECS,
  RESERVE_EMAIL,
  reserveHref,
  sceneById,
} from '../src/data/scenes';
import {
  copyOpacityKeyframes,
  layerOpacityKeyframes,
  panelKeyframes,
  photoScaleKeyframes,
  sceneProgress,
  type Keyframes,
} from '../src/lib/flight';

/** Linear sample of a keyframe track at scroll progress p. */
function sample(kf: Keyframes, p: number): number {
  const { positions, values } = kf;
  if (p <= positions[0]) return values[0];
  for (let i = 1; i < positions.length; i++) {
    if (p <= positions[i]) {
      const t = (p - positions[i - 1]) / (positions[i] - positions[i - 1]);
      return values[i - 1] + t * (values[i] - values[i - 1]);
    }
  }
  return values[values.length - 1];
}

describe('flight', () => {
  it('the first scene is visible at the top, the last at the bottom', () => {
    expect(sample(layerOpacityKeyframes(0, 7), 0)).toBe(1);
    expect(sample(layerOpacityKeyframes(6, 7), 1)).toBe(1);
    expect(sample(layerOpacityKeyframes(0, 7), 1)).toBe(0);
    expect(sample(layerOpacityKeyframes(6, 7), 0)).toBe(0);
  });

  it('scenes crossfade at each boundary — opacities sum to 1 there', () => {
    for (let i = 0; i < 6; i++) {
      const boundary = (i + 1) / 7;
      const out = sample(layerOpacityKeyframes(i, 7), boundary);
      const inn = sample(layerOpacityKeyframes(i + 1, 7), boundary);
      expect(out).toBeCloseTo(0.5, 5);
      expect(inn).toBeCloseTo(0.5, 5);
      expect(out + inn).toBeCloseTo(1, 5);
    }
  });

  it('each photo zooms from 1 to its zoom max across its segment', () => {
    for (let i = 0; i < 7; i++) {
      const kf = photoScaleKeyframes(i, 7, 1.25);
      expect(sample(kf, kf.positions[0])).toBe(1);
      expect(sample(kf, kf.positions[kf.positions.length - 1])).toBe(1.25);
    }
    const mobile = photoScaleKeyframes(2, 7, 1.12);
    expect(sample(mobile, mobile.positions[mobile.positions.length - 1])).toBe(1.12);
  });

  it('hero copy is visible on entry, closing copy stays at the end', () => {
    expect(sample(copyOpacityKeyframes(0, 7), 0)).toBe(1);
    expect(sample(copyOpacityKeyframes(6, 7), 1)).toBe(1);
    expect(sample(copyOpacityKeyframes(3, 7), 0)).toBe(0);
    expect(sample(copyOpacityKeyframes(3, 7), 1)).toBe(0);
  });

  it('sceneProgress centres each scene in its segment', () => {
    expect(sceneProgress(0, 7)).toBeCloseTo(0.5 / 7, 5);
    expect(sceneProgress(3, 7)).toBeCloseTo(3.5 / 7, 5);
    expect(sceneProgress(6, 7)).toBeCloseTo(6.5 / 7, 5);
  });

  it('the reserve panel only rises at the very end of the scroll', () => {
    expect(sample(panelKeyframes().opacity, 0.5)).toBe(0);
    expect(sample(panelKeyframes().opacity, 0.88)).toBe(0);
    expect(sample(panelKeyframes().opacity, 1)).toBe(1);
  });
});

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');

describe('scenes', () => {
  it('has the 7 scenes of the reel, in order', () => {
    expect(SCENES.map((s) => s.id)).toEqual([
      'tower',
      'pool',
      'step-inside',
      'living',
      'further-in',
      'suites',
      'reserve',
    ]);
  });

  it('has unique ids and a kind for every scene', () => {
    const ids = SCENES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SCENES) {
      expect(['hero', 'photo', 'chapter', 'closing']).toContain(s.kind);
      expect(s.title.length).toBeGreaterThan(0);
    }
  });

  it('every scene photo exists under public/assets/', () => {
    for (const s of SCENES) {
      expect(existsSync(join(ASSETS, s.img)), `${s.id} -> ${s.img} exists`).toBe(true);
    }
  });

  it('the journey starts at the tower and ends at the reserve panel', () => {
    expect(SCENES[0].kind).toBe('hero');
    expect(SCENES[SCENES.length - 1].kind).toBe('closing');
    expect(SCENES[SCENES.length - 1].id).toBe('reserve');
  });

  it('the chapter lines are exactly the reel’s', () => {
    const chapters = SCENES.filter((s) => s.kind === 'chapter').map((s) => s.title);
    expect(chapters).toEqual(['Step inside.', 'Further in.']);
    expect(sceneById('reserve')!.title).toBe('Not a mirage.');
  });
});

describe('nav', () => {
  it('TOWER / LIVING / SUITES each resolve to a scene', () => {
    expect(NAV_LINKS.map((l) => l.label)).toEqual(['TOWER', 'LIVING', 'SUITES']);
    for (const l of NAV_LINKS) {
      expect(sceneById(l.target), `${l.label} -> #${l.target}`).toBeDefined();
    }
  });
});

describe('reserve', () => {
  it('shows exactly the specs the reel shows — no invented price', () => {
    expect([...RESERVE_SPECS]).toEqual([
      '4 Bedrooms',
      'Private Infinity Pool',
      'Price on request',
    ]);
  });

  it('reserves by mailto to the SARAB address', () => {
    expect(RESERVE_EMAIL).toBe('reserve@sarab.example');
    expect(reserveHref()).toContain('mailto:reserve@sarab.example');
    expect(reserveHref()).toContain('Private%20viewing');
  });
});
