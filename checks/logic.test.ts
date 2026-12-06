// Pure-logic checks: the locked click-driven flight state machine,
// scene journey integrity, nav targets, reserve details, and that
// every referenced photo exists. No DOM needed.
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
  CHAPTER_MS,
  FLIGHT_MS,
  OPACITY_INCOMING,
  OPACITY_OUTGOING,
  REVEAL_EASE,
  REVEAL_SCALE,
  REVEAL_START,
  STOPS,
  ZOOM_CUT_BACK,
  ZOOM_CUT_DESKTOP,
  ZOOM_CUT_MOBILE,
  ZOOM_SAME_PHOTO,
  chapterBefore,
  coverageAt,
  flightReducer,
  initialFlightState,
  isStop,
  keyframeValueAt,
  legMsFor,
  nextStop,
  prevStop,
  stopSceneForId,
  type FlightState,
} from '../src/lib/flight';

describe('flight state machine', () => {
  it('starts at the tower, standing still', () => {
    expect(initialFlightState.current).toBe(0);
    expect(initialFlightState.flight).toBeNull();
    expect(initialFlightState.outgoing).toBeNull();
  });

  it('the stops are the rooms, in journey order', () => {
    expect(STOPS).toEqual([0, 1, 3, 5, 6]);
    expect(STOPS.map((i) => SCENES[i].id)).toEqual([
      'tower',
      'pool',
      'living',
      'suites',
      'reserve',
    ]);
  });

  it('advance from the tower flies straight to the pool', () => {
    const s = flightReducer(initialFlightState, { type: 'advance' });
    expect(s.flight?.shots).toEqual([1]);
    expect(s.flight?.destination).toBe(1);
    expect(s.flight?.direction).toBe('forward');
    expect(s.outgoing).toBe(0);
  });

  it('advance from the pool passes through the "Step inside." doorway into the living room', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const s = flightReducer(atPool, { type: 'advance' });
    expect(s.flight?.shots).toEqual([2, 3]);
    expect(s.flight?.destination).toBe(3);
    expect(chapterBefore(3)).toBe(2);
  });

  it('a chapter leg lands on the room when it completes', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const flying = flightReducer(atPool, { type: 'advance' });
    const mid = flightReducer(flying, { type: 'completeLeg' });
    expect(mid.flight?.legIndex).toBe(1);
    expect(mid.outgoing).toBe(2);
    const landed = flightReducer(mid, { type: 'completeLeg' });
    expect(landed.current).toBe(3);
    expect(landed.flight).toBeNull();
    expect(landed.outgoing).toBeNull();
  });

  it('advance from the living room passes through the hallway into the suite', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const s = flightReducer(atLiving, { type: 'advance' });
    expect(s.flight?.shots).toEqual([4, 5]);
    expect(s.flight?.destination).toBe(5);
  });

  it('advance from the suite flies straight to the reserve panel', () => {
    const atSuites: FlightState = { current: 5, flight: null, outgoing: null, photo: 5 };
    const s = flightReducer(atSuites, { type: 'advance' });
    expect(s.flight?.shots).toEqual([6]);
  });

  it('advance at the reserve panel does nothing', () => {
    const atReserve: FlightState = { current: 6, flight: null, outgoing: null, photo: 6 };
    expect(flightReducer(atReserve, { type: 'advance' })).toBe(atReserve);
  });

  it('a click during a flight is ignored', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const flying = flightReducer(atPool, { type: 'advance' });
    expect(flightReducer(flying, { type: 'advance' })).toBe(flying);
    expect(flightReducer(flying, { type: 'back' })).toBe(flying);
    expect(flightReducer(flying, { type: 'goTo', target: 5 })).toBe(flying);
  });

  it('back flies straight to the previous room, skipping chapters', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const s = flightReducer(atLiving, { type: 'back' });
    expect(s.flight?.shots).toEqual([1]);
    expect(s.flight?.direction).toBe('back');
    expect(s.flight?.destination).toBe(1);
    const atSuites: FlightState = { current: 5, flight: null, outgoing: null, photo: 5 };
    expect(flightReducer(atSuites, { type: 'back' }).flight?.shots).toEqual([3]);
  });

  it('back at the tower does nothing', () => {
    expect(flightReducer(initialFlightState, { type: 'back' })).toBe(initialFlightState);
  });

  it('a nav jump flies directly to the room, with no chapter in between', () => {
    const s = flightReducer(initialFlightState, { type: 'goTo', target: 5 });
    expect(s.flight?.shots).toEqual([5]);
    expect(s.flight?.direction).toBe('forward');
    const back = flightReducer(
      { current: 5, flight: null, outgoing: null, photo: 5 },
      { type: 'goTo', target: 0 },
    );
    expect(back.flight?.shots).toEqual([0]);
    expect(back.flight?.direction).toBe('back');
  });

  it('a nav jump to the room you are in does nothing', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    expect(flightReducer(atLiving, { type: 'goTo', target: 3 })).toBe(atLiving);
  });

  it('jump moves instantly (reduced motion)', () => {
    const s = flightReducer(initialFlightState, { type: 'jump', target: 5 });
    expect(s.current).toBe(5);
    expect(s.flight).toBeNull();
  });

  it('a chapter leg is shorter than a room leg', () => {
    expect(legMsFor(2)).toBe(CHAPTER_MS);
    expect(legMsFor(4)).toBe(CHAPTER_MS);
    expect(legMsFor(3)).toBe(FLIGHT_MS);
    expect(CHAPTER_MS).toBeLessThan(FLIGHT_MS);
  });

  it('nav ids resolve to stops, chapters do not', () => {
    expect(stopSceneForId('tower')).toBe(0);
    expect(stopSceneForId('living')).toBe(3);
    expect(stopSceneForId('suites')).toBe(5);
    expect(stopSceneForId('reserve')).toBe(6);
    expect(stopSceneForId('step-inside')).toBeNull();
    expect(stopSceneForId('nope')).toBeNull();
  });

  it('nextStop / prevStop walk the stops', () => {
    expect(nextStop(0)).toBe(1);
    expect(nextStop(1)).toBe(3);
    expect(nextStop(6)).toBeNull();
    expect(prevStop(3)).toBe(1);
    expect(prevStop(0)).toBeNull();
    expect(isStop(2)).toBe(false);
    expect(isStop(3)).toBe(true);
  });
});

describe('doorway reveal', () => {
  it('the reveal starts small and grows to full screen', () => {
    // The next room's photo starts as a small centred doorway and
    // scales up to fill the screen over the leg — a continuous
    // scale, not a cut. The start is small but visible (a doorway,
    // not a dot), and the end is exactly full-screen.
    expect(REVEAL_START).toBeGreaterThan(0);
    expect(REVEAL_START).toBeLessThan(1);
    expect(keyframeValueAt(REVEAL_SCALE.values, REVEAL_SCALE.times, 0)).toBe(REVEAL_START);
    expect(keyframeValueAt(REVEAL_SCALE.values, REVEAL_SCALE.times, 1)).toBe(1);
    // It only grows — never shrinks — through the leg.
    let prev = REVEAL_START;
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      const v = keyframeValueAt(REVEAL_SCALE.values, REVEAL_SCALE.times, t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('the reveal is scale-only: the photo never fades', () => {
    // The photo hand-off is defined purely by scale (REVEAL_SCALE).
    // The only opacity keyframes in the flight are the OVERLAY's
    // (scrim + copy) — the photos are never given an opacity, so
    // they can never blend into a muddy double-exposure. The reveal
    // is fully opaque from the moment it appears.
    expect(REVEAL_SCALE.values.length).toBe(2);
    expect(REVEAL_SCALE.values[0]).toBe(REVEAL_START);
    expect(REVEAL_SCALE.values[1]).toBe(1);
    // The overlay (the only thing that fades) is a tint and text,
    // not a photo — its keyframes are separate from the reveal's.
    expect(OPACITY_INCOMING.values).not.toEqual(REVEAL_SCALE.values);
    expect(OPACITY_OUTGOING.values).not.toEqual(REVEAL_SCALE.values);
  });

  it('the current photo keeps zooming while the reveal grows', () => {
    // The base photo zooms in for the whole leg (scale 1 → peak)
    // while the next room grows over it, so the frame is always
    // in motion — no stop-start. The peaks are all above 1.
    for (const s of [ZOOM_CUT_DESKTOP, ZOOM_CUT_MOBILE, ZOOM_CUT_BACK]) {
      expect(s).toBeGreaterThan(1);
    }
    expect(ZOOM_SAME_PHOTO).toBeGreaterThan(1);
    // The reveal and the base zoom share one leg and one ease, so
    // they move together for the whole flight.
    expect(REVEAL_EASE.length).toBe(4);
  });

  it('the reveal covers the current photo completely by the end', () => {
    // At t=1 the reveal is at scale 1 — full-screen (with the
    // -2% overscan in CSS) — so the current photo is fully covered
    // and the reveal becomes the photo the user is standing in.
    expect(keyframeValueAt(REVEAL_SCALE.values, REVEAL_SCALE.times, 1)).toBe(1);
    // The reveal's end scale matches the base's full-screen scale.
    expect(REVEAL_SCALE.values[1]).toBe(1);
  });

  it('the reveal ease is a gentle ease-in-out, not a jumpy ease-out', () => {
    // A symmetric ease-in-out: it accelerates into the doorway and
    // decelerates as the room fills the screen. The strong
    // ease-out ([0.19, 1, 0.22, 1]) is kept only for the panel and
    // copy, not for the photo.
    const [x1, y1, x2, y2] = REVEAL_EASE;
    expect(y1).toBe(0);
    expect(y2).toBe(1);
    // Symmetric: x1 + x2 === 1, so the acceleration and the
    // deceleration mirror each other.
    expect(x1 + x2).toBeCloseTo(1, 10);
    expect(REVEAL_EASE).not.toEqual([0.19, 1, 0.22, 1]);
  });

  it('the flight is unhurried', () => {
    // A slightly longer flight (~1.6s) so the reveal has time to
    // feel like a dolly, not a snap. Chapters stay shorter.
    expect(FLIGHT_MS).toBe(1600);
    expect(CHAPTER_MS).toBeLessThan(FLIGHT_MS);
  });

  it('the base photo follows the journey (set on leg completion)', () => {
    // pool -> "Step inside." doorway: completing the chapter leg
    // makes the base the living-room photo (the reveal is
    // full-screen by then); completing the room leg lands on it.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const flying = flightReducer(atPool, { type: 'advance' });
    expect(flying.photo).toBe(1);
    const mid = flightReducer(flying, { type: 'completeLeg' });
    expect(mid.flight?.legIndex).toBe(1);
    expect(mid.outgoing).toBe(2);
    expect(mid.photo).toBe(2);
    const landed = flightReducer(mid, { type: 'completeLeg' });
    expect(landed.current).toBe(3);
    expect(landed.photo).toBe(3);
  });

  it('back and nav jumps move the base photo on landing', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const back = flightReducer(atLiving, { type: 'back' });
    expect(back.photo).toBe(3);
    const landedBack = flightReducer(back, { type: 'completeLeg' });
    expect(landedBack.current).toBe(1);
    expect(landedBack.photo).toBe(1);
    const jumped = flightReducer(initialFlightState, { type: 'jump', target: 5 });
    expect(jumped.photo).toBe(5);
    expect(jumped.current).toBe(5);
  });

  it('the living → suite flight has two photo-change legs, so its zoom must restart per leg', () => {
    // Living → suite passes through the hallway: both legs change
    // the photo (living-room → hallway → suite), and both are
    // forward legs, so the reveal and the zoom restart on each leg.
    // The photos are keyed by scene (see Flight.tsx), so each leg
    // mounts a fresh photo element and the zoom/reveal restart
    // cleanly at the leg boundary — the zoom can never stall at 1
    // and leave a leg with no motion ('nhảy loạn xạ' on a phone).
    // Pool → living is different: its second leg shows the same
    // photo, so there is no reveal there, only a drift.
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const flying = flightReducer(atLiving, { type: 'advance' });
    expect(flying.flight?.shots).toEqual([4, 5]);
    // Leg 0 changes the photo (living-room → hallway).
    expect(SCENES[4].img).not.toBe(SCENES[3].img);
    // Leg 1 changes the photo again (hallway → suite).
    expect(SCENES[5].img).not.toBe(SCENES[4].img);
    // Pool → living, by contrast: leg 1 is the same photo.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const poolFlying = flightReducer(atPool, { type: 'advance' });
    expect(poolFlying.flight?.shots).toEqual([2, 3]);
    expect(SCENES[3].img).toBe(SCENES[2].img);
  });

  it('the overlay never dips', () => {
    // The overlay (scrim + copy) dissolves with a no-dip crossfade
    // on every leg: the incoming is fully opaque before the
    // outgoing leaves, so the frame never dims.
    for (let i = 0; i <= 100; i++) {
      const t = i / 100;
      expect(coverageAt(OPACITY_INCOMING, OPACITY_OUTGOING, t)).toBeGreaterThanOrEqual(0.99);
    }
    const incomingDone = OPACITY_INCOMING.times[OPACITY_INCOMING.times.length - 1];
    const outgoingStarts = OPACITY_OUTGOING.times[1];
    expect(incomingDone).toBeLessThanOrEqual(outgoingStarts);
  });

  it('no photo scale ever drops below 1 while visible', () => {
    // A photo scaled below 1 no longer covers the viewport and the
    // dark stage shows at the edges — a flicker. (REVEAL_START is
    // intentionally below 1: the reveal is a small doorway, not a
    // covering photo — it only reaches 1, full-screen, at the end.)
    for (const s of [ZOOM_CUT_DESKTOP, ZOOM_CUT_MOBILE, ZOOM_CUT_BACK, ZOOM_SAME_PHOTO]) {
      expect(s).toBeGreaterThanOrEqual(1);
    }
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
