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
  CUT_AT,
  CUT_WINDOW,
  FLIGHT_MS,
  OPACITY_INCOMING,
  OPACITY_INCOMING_SAME,
  OPACITY_OUTGOING,
  OPACITY_OUTGOING_SAME,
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

describe('flight hand-off (discrete swap)', () => {
  it('the stage shows exactly one photo at a time', () => {
    // The state machine carries a single `photo` scene index — the
    // stage holds one visible photo element, never a pair of layers
    // with opacities, so two photos can never both be visible.
    expect(initialFlightState.photo).toBe(0);
    const flying = flightReducer(initialFlightState, { type: 'advance' });
    expect(flying.photo).toBe(0);
    expect(SCENES[flying.photo].id).toBe('tower');
  });

  it('the cut flips the photo discretely at the midpoint, with no intermediate', () => {
    const flying = flightReducer(initialFlightState, { type: 'advance' });
    // Before the cut the photo is still the outgoing room.
    expect(flying.photo).toBe(0);
    const cut = flightReducer(flying, { type: 'cut', legIndex: 0 });
    // After the cut the photo is the incoming room — one step, no
    // value in between (there is no opacity fade to interpolate).
    expect(cut.photo).toBe(1);
    // A cut for a leg that already finished does nothing.
    expect(flightReducer(cut, { type: 'cut', legIndex: 99 })).toBe(cut);
    // A cut with no flight does nothing.
    expect(flightReducer(initialFlightState, { type: 'cut', legIndex: 0 })).toBe(
      initialFlightState,
    );
  });

  it('the photo follows the journey through chapter doorways', () => {
    // pool -> "Step inside." doorway: the cut flips the photo to
    // the living-room photo; the room leg that follows shows the
    // same photo, so its cut changes the scene but not the image.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const flying = flightReducer(atPool, { type: 'advance' });
    expect(flying.photo).toBe(1);
    const cutChapter = flightReducer(flying, { type: 'cut', legIndex: 0 });
    expect(cutChapter.photo).toBe(2);
    const mid = flightReducer(cutChapter, { type: 'completeLeg' });
    expect(mid.photo).toBe(2);
    const cutRoom = flightReducer(mid, { type: 'cut', legIndex: 1 });
    expect(cutRoom.photo).toBe(3);
    expect(SCENES[cutRoom.photo].img).toBe(SCENES[2].img);
    const landed = flightReducer(cutRoom, { type: 'completeLeg' });
    expect(landed.current).toBe(3);
    expect(landed.photo).toBe(3);
  });

  it('back and nav jumps move the photo discretely too', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const back = flightReducer(atLiving, { type: 'back' });
    expect(back.photo).toBe(3);
    const cutBack = flightReducer(back, { type: 'cut', legIndex: 0 });
    expect(cutBack.photo).toBe(1);
    const jumped = flightReducer(initialFlightState, { type: 'jump', target: 5 });
    expect(jumped.photo).toBe(5);
    expect(jumped.current).toBe(5);
  });

  it('the living → suite flight has two photo-change legs, so its zoom must restart per leg', () => {
    // Living → suite passes through the hallway: both legs change
    // the photo (living-room → hallway → suite), and both are
    // forward legs, so the zoom keyframes are identical across
    // the leg boundary. A declarative animation memoised on those
    // keyframes would not restart — the room leg would run with
    // the scale stalled at 1 and the source swap at its cut
    // unmasked, so the photo just jumped ('nhảy loạn xạ' on a
    // phone). The zoom is therefore restarted explicitly per leg
    // (see Flight.tsx). Pool → living is different: its second
    // leg shows the same photo, so its keyframes change there.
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

  it('the overlay hard-cuts at the same midpoint as the photo', () => {
    // The overlay (scrim + copy) is hidden before the cut and fully
    // visible after it — the same instant the single photo's source
    // swaps — so the scrim change is masked by the photo cut.
    const before = CUT_AT - 0.01;
    expect(keyframeValueAt(OPACITY_INCOMING.values, OPACITY_INCOMING.times, before)).toBe(0);
    expect(keyframeValueAt(OPACITY_OUTGOING.values, OPACITY_OUTGOING.times, before)).toBe(1);
    const after = CUT_AT + CUT_WINDOW;
    expect(keyframeValueAt(OPACITY_INCOMING.values, OPACITY_INCOMING.times, after)).toBe(1);
    expect(keyframeValueAt(OPACITY_OUTGOING.values, OPACITY_OUTGOING.times, after)).toBe(0);
  });

  it('the same-photo overlay never dips', () => {
    // A chapter into its room dissolves only the overlay (the photo
    // is a single element showing the same image), and the overlay
    // crossfade is no-dip: the incoming is fully opaque before the
    // outgoing leaves.
    for (let i = 0; i <= 100; i++) {
      const t = i / 100;
      expect(coverageAt(OPACITY_INCOMING_SAME, OPACITY_OUTGOING_SAME, t)).toBeGreaterThanOrEqual(
        0.99,
      );
    }
    const incomingDone =
      OPACITY_INCOMING_SAME.times[OPACITY_INCOMING_SAME.times.length - 1];
    const outgoingStarts = OPACITY_OUTGOING_SAME.times[1];
    expect(incomingDone).toBeLessThanOrEqual(outgoingStarts);
  });

  it('no photo scale ever drops below 1 while visible', () => {
    // A photo scaled below 1 no longer covers the viewport and the
    // dark stage shows at the edges — a flicker.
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
