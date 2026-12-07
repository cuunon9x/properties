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
  CHAPTER_COPY_AT,
  CHAPTER_MS,
  CHAPTER_MS_MOBILE,
  CHAPTER_OUT_EASE,
  CUT_AT,
  DISSOLVE_MS,
  DRONE_DRIFT_EASE,
  DRONE_IN_EASE,
  DRONE_OUT_EASE,
  DRONE_PEAK_BACK,
  DRONE_PEAK_BACK_MOBILE,
  DRONE_PEAK_DESKTOP,
  DRONE_PEAK_MOBILE,
  FLIGHT_MS,
  FLIGHT_MS_MOBILE,
  OPACITY_INCOMING,
  OPACITY_OUTGOING,
  STOPS,
  ZOOM_SAME_PHOTO,
  chapterBefore,
  coverageAt,
  droneScaleKeyframes,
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

  it('advance from the pool passes through the "Step inside." pass-through into the living room', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const s = flightReducer(atPool, { type: 'advance' });
    expect(s.flight?.shots).toEqual([2, 3]);
    expect(s.flight?.destination).toBe(3);
    expect(chapterBefore(3)).toBe(2);
  });

  it('a chapter leg lands on the room when it completes', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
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
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
    const s = flightReducer(atLiving, { type: 'advance' });
    expect(s.flight?.shots).toEqual([4, 5]);
    expect(s.flight?.destination).toBe(5);
  });

  it('advance from the suite flies straight to the reserve panel', () => {
    const atSuites: FlightState = { current: 5, flight: null, outgoing: null, photo: 5, dissolve: null };
    const s = flightReducer(atSuites, { type: 'advance' });
    expect(s.flight?.shots).toEqual([6]);
  });

  it('advance at the reserve panel does nothing', () => {
    const atReserve: FlightState = { current: 6, flight: null, outgoing: null, photo: 6, dissolve: null };
    expect(flightReducer(atReserve, { type: 'advance' })).toBe(atReserve);
  });

  it('a click during a flight is ignored', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const flying = flightReducer(atPool, { type: 'advance' });
    expect(flightReducer(flying, { type: 'advance' })).toBe(flying);
    expect(flightReducer(flying, { type: 'back' })).toBe(flying);
    expect(flightReducer(flying, { type: 'goTo', target: 5 })).toBe(flying);
  });

  it('back flies straight to the previous room, skipping chapters', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
    const s = flightReducer(atLiving, { type: 'back' });
    expect(s.flight?.shots).toEqual([1]);
    expect(s.flight?.direction).toBe('back');
    expect(s.flight?.destination).toBe(1);
    const atSuites: FlightState = { current: 5, flight: null, outgoing: null, photo: 5, dissolve: null };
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
      { current: 5, flight: null, outgoing: null, photo: 5, dissolve: null },
      { type: 'goTo', target: 0 },
    );
    expect(back.flight?.shots).toEqual([0]);
    expect(back.flight?.direction).toBe('back');
  });

  it('a nav jump to the room you are in does nothing', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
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

describe('drone fly-in', () => {
  it('the drone flies in deep, then zooms out to reveal', () => {
    // A photo-change leg flies in deep (scale 1 → ~2.2), passes
    // through at the peak, and reveals by zooming out to 1. A
    // shallow zoom (1.25) reads as a slideshow; ~2.2 reads as a
    // drone flying into the building.
    const fwd = droneScaleKeyframes('forward', false, false);
    expect(fwd.values).toEqual([1, DRONE_PEAK_DESKTOP, 1]);
    expect(fwd.times).toEqual([0, CUT_AT, 1]);
    expect(DRONE_PEAK_DESKTOP).toBeGreaterThanOrEqual(2.0);
    expect(keyframeValueAt(fwd.values, fwd.times, 0)).toBe(1);
    expect(keyframeValueAt(fwd.values, fwd.times, CUT_AT)).toBe(DRONE_PEAK_DESKTOP);
    expect(keyframeValueAt(fwd.values, fwd.times, 1)).toBe(1);
    // Mobile is much shallower, so the peak stays recognisable
    // detail and the per-frame GPU cost stays low.
    const mob = droneScaleKeyframes('forward', false, true);
    expect(mob.values[1]).toBe(DRONE_PEAK_MOBILE);
    expect(DRONE_PEAK_MOBILE).toBe(1.5);
    expect(DRONE_PEAK_MOBILE).toBeLessThan(DRONE_PEAK_DESKTOP);
    // The scale only rises to the peak, then only falls.
    let prev = 1;
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      const v = keyframeValueAt(fwd.values, fwd.times, t);
      if (t <= CUT_AT) {
        expect(v).toBeGreaterThanOrEqual(prev);
      } else {
        expect(v).toBeLessThanOrEqual(prev);
      }
      prev = v;
    }
  });

  it('the swap happens at the peak', () => {
    // The pass-through is at CUT_AT — exactly where the scale
    // peaks — so the content change happens when the image is
    // most abstract. The scale keyframes put their peak there too.
    expect(CUT_AT).toBe(0.5);
    const fwd = droneScaleKeyframes('forward', false, false);
    expect(fwd.times[1]).toBe(CUT_AT);
    expect(keyframeValueAt(fwd.values, fwd.times, CUT_AT)).toBe(fwd.values[1]);
    // A same-photo leg has no peak and no swap — it only drifts.
    const same = droneScaleKeyframes('forward', true, false);
    expect(same.values).toEqual([1, ZOOM_SAME_PHOTO]);
    expect(same.times).toEqual([0, 1]);
  });

  it('the pass-through is a short dissolve, not a hard cut', () => {
    // At the peak the incoming shot begins dissolving in over the
    // outgoing shot (a second photo layer fading in), and only
    // after the dissolve does the base photo flip. A hard src flip
    // at the peak read as a visible cut on the user's iPhone: at
    // the 1.5x mobile peak the image is still recognisable, so the
    // content change was not masked the way it is at the 2.2x
    // desktop peak — the user reported 'vẫn loạn' even after the
    // gentler zoom and slower legs on the fresh ?v=3 link. A
    // stale dissolve (a timer firing after its leg finished) is a
    // no-op, and a dissolve on a same-photo leg changes nothing.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const flying = flightReducer(atPool, { type: 'advance' });
    expect(flying.photo).toBe(1);
    expect(flying.dissolve).toBeNull();
    // The dissolve starts at the pass-through: the incoming shot
    // is dissolving in, but the base photo is still the pool.
    const dissolving = flightReducer(flying, { type: 'dissolve', legIndex: 0 });
    expect(dissolving.dissolve).toBe(2);
    expect(dissolving.photo).toBe(1);
    // A dissolve for the wrong leg is ignored.
    expect(flightReducer(flying, { type: 'dissolve', legIndex: 1 })).toBe(flying);
    // The cut (after the dissolve) flips the base photo and ends
    // the dissolve.
    const cut = flightReducer(dissolving, { type: 'cut', legIndex: 0 });
    expect(cut.photo).toBe(2);
    expect(cut.dissolve).toBeNull();
    // A cut for the wrong leg is ignored.
    expect(flightReducer(dissolving, { type: 'cut', legIndex: 1 })).toBe(dissolving);
    // Completing the leg clears any dissolve.
    const mid = flightReducer(dissolving, { type: 'completeLeg' });
    expect(mid.dissolve).toBeNull();
    expect(mid.photo).toBe(2);
    // A dissolve on a same-photo leg changes nothing (same image).
    const sameDissolve = flightReducer(mid, { type: 'dissolve', legIndex: 1 });
    expect(sameDissolve).toBe(mid);
    expect(sameDissolve.dissolve).toBeNull();
  });

  it('the dissolve is short and fits inside the second half of the shortest leg', () => {
    // The dissolve (~280ms) is long enough to read as a smooth
    // content change (not a cut) and short enough that it never
    // lingers as a double-exposure (the long crossfade that
    // flickered before). It must fit inside the second half of
    // the shortest leg (the desktop chapter leg: 1600ms * 0.5 =
    // 800ms), with the reveal still to run after it.
    expect(DISSOLVE_MS).toBeGreaterThanOrEqual(250);
    expect(DISSOLVE_MS).toBeLessThanOrEqual(300);
    expect(DISSOLVE_MS).toBeLessThan(CHAPTER_MS * (1 - CUT_AT));
    expect(DISSOLVE_MS).toBeLessThan(FLIGHT_MS_MOBILE * (1 - CUT_AT));
  });

  it('the fly-in accelerates and the reveal decelerates', () => {
    // The fly-in is an ease-in (it starts flat, y1 = 0, so the
    // camera picks up speed as it approaches the building) and
    // the reveal is an ease-out (it ends flat, y2 = 1, so the
    // drone slows as it arrives and the room is revealed gently).
    // They are different eases for the two halves of the flight.
    expect(DRONE_IN_EASE[1]).toBe(0);
    expect(DRONE_OUT_EASE[3]).toBe(1);
    expect(DRONE_IN_EASE).not.toEqual(DRONE_OUT_EASE);
    const fwd = droneScaleKeyframes('forward', false, false);
    expect(fwd.eases).toEqual([DRONE_IN_EASE, DRONE_OUT_EASE]);
    // The same-photo drift is a gentle symmetric ease-in-out.
    const [x1, y1, x2, y2] = DRONE_DRIFT_EASE;
    expect(y1).toBe(0);
    expect(y2).toBe(1);
    expect(x1 + x2).toBeCloseTo(1, 10);
  });

  it('back is a shallower pass-through', () => {
    // Backing out of a room is a shallower pass-through than
    // plunging in: the drone ducks back through the doorway it
    // entered, rather than flying deep again.
    expect(DRONE_PEAK_BACK).toBeGreaterThan(1);
    expect(DRONE_PEAK_BACK).toBeLessThan(DRONE_PEAK_DESKTOP);
    const back = droneScaleKeyframes('back', false, false);
    expect(back.values).toEqual([1, DRONE_PEAK_BACK, 1]);
    expect(back.times).toEqual([0, CUT_AT, 1]);
    // On a phone the back pass-through is shallower still (1.3x),
    // and it stays shallower than the forward peak on both.
    expect(DRONE_PEAK_BACK_MOBILE).toBe(1.3);
    expect(DRONE_PEAK_BACK_MOBILE).toBeLessThan(DRONE_PEAK_BACK);
    expect(DRONE_PEAK_BACK_MOBILE).toBeLessThan(DRONE_PEAK_MOBILE);
    const backMob = droneScaleKeyframes('back', false, true);
    expect(backMob.values).toEqual([1, DRONE_PEAK_BACK_MOBILE, 1]);
    expect(backMob.times).toEqual([0, CUT_AT, 1]);
  });

  it('the flight is unhurried', () => {
    // A slightly longer flight (~1.8s) so the drone has time to
    // fly in deep and reveal the room, not snap. Chapters are
    // shorter than room legs, but NOT short: the chapter leg is
    // 1600ms, so the deep zoom + swap + reveal read as a slow
    // drone move. The old 1000ms squeezed the fly-in and the
    // reveal into 500ms halves, which read as chaos ('loạn xạ lúc
    // vào step') on the user's phone, and the cloud verification
    // could never catch a frame above 1.5x on the pool → living
    // chapter leg.
    expect(FLIGHT_MS).toBe(1800);
    expect(CHAPTER_MS).toBe(1600);
    expect(CHAPTER_MS).toBeLessThan(FLIGHT_MS);
    // On a phone every leg is slower still (2000ms): the deep zoom
    // on a narrow portrait crop is heavier on the GPU, so a slower
    // leg keeps the flight smooth.
    expect(FLIGHT_MS_MOBILE).toBe(2000);
    expect(CHAPTER_MS_MOBILE).toBe(2000);
    expect(FLIGHT_MS_MOBILE).toBeGreaterThan(FLIGHT_MS);
    expect(CHAPTER_MS_MOBILE).toBeGreaterThan(CHAPTER_MS);
  });

  it('on a phone the flight is gentler: a shallower peak and longer legs', () => {
    // On a portrait phone the landscape photo is cropped to a
    // narrow vertical slice, so a deep zoom is both more intense
    // (the visible slice narrows fast) and heavier on the GPU (a
    // large bitmap scaled in real time) — the user still reported
    // the 'Step inside.' leg as chaotic ('vẫn loạn nguyên, chưa
    // fix bất kể gì') after the desktop chapter leg was fixed and
    // verified smooth. On a phone the flight peaks lower and lasts
    // longer; desktop is unchanged.
    expect(legMsFor(2, true)).toBe(CHAPTER_MS_MOBILE);
    expect(legMsFor(4, true)).toBe(CHAPTER_MS_MOBILE);
    expect(legMsFor(3, true)).toBe(FLIGHT_MS_MOBILE);
    expect(legMsFor(1, true)).toBe(FLIGHT_MS_MOBILE);
    expect(CHAPTER_MS_MOBILE).toBeGreaterThan(CHAPTER_MS);
    expect(FLIGHT_MS_MOBILE).toBeGreaterThan(FLIGHT_MS);
    // Desktop is unchanged.
    expect(legMsFor(2)).toBe(CHAPTER_MS);
    expect(legMsFor(3)).toBe(FLIGHT_MS);
    // The forward peak drops from 2.2x to 1.5x on a phone...
    const mobFwd = droneScaleKeyframes('forward', false, true);
    expect(mobFwd.values).toEqual([1, DRONE_PEAK_MOBILE, 1]);
    expect(mobFwd.times).toEqual([0, CUT_AT, 1]);
    expect(DRONE_PEAK_MOBILE).toBeLessThan(DRONE_PEAK_DESKTOP);
    // ...and the back peak from 1.6x to 1.3x.
    const mobBack = droneScaleKeyframes('back', false, true);
    expect(mobBack.values).toEqual([1, DRONE_PEAK_BACK_MOBILE, 1]);
    expect(mobBack.times).toEqual([0, CUT_AT, 1]);
    expect(DRONE_PEAK_BACK_MOBILE).toBeLessThan(DRONE_PEAK_BACK);
    // Back stays shallower than forward, on both.
    expect(DRONE_PEAK_BACK_MOBILE).toBeLessThan(DRONE_PEAK_MOBILE);
    expect(DRONE_PEAK_BACK).toBeLessThan(DRONE_PEAK_DESKTOP);
    // A same-photo leg is the same gentle drift on both.
    expect(droneScaleKeyframes('forward', true, true)).toEqual(
      droneScaleKeyframes('forward', true, false),
    );
  });

  it('a chapter leg reveals gently and its line comes in after the pass-through', () => {
    // A chapter leg ('Step inside.', 'Further in.') reveals with
    // the gentle CHAPTER_OUT_EASE, not the strong DRONE_OUT_EASE:
    // the strong ease collapses most of the zoom-out into the
    // first ~150ms after the cut, so the room snaps nearly to full
    // frame even when the zoom ran. The chapter reveal spreads the
    // zoom-out evenly over the whole reveal, so the room opens
    // over ~400ms. And the chapter line fades in AFTER the
    // pass-through (CHAPTER_COPY_AT > CUT_AT), so the text fade
    // never competes with the photo zoom and the swap at the same
    // instant.
    const chapter = droneScaleKeyframes('forward', false, false, true);
    expect(chapter.values).toEqual([1, DRONE_PEAK_DESKTOP, 1]);
    expect(chapter.eases).toEqual([DRONE_IN_EASE, CHAPTER_OUT_EASE]);
    expect(CHAPTER_OUT_EASE).not.toEqual(DRONE_OUT_EASE);
    // A gentle symmetric ease-in-out: slow at both ends, so the
    // reveal neither plunges at the start nor snaps at the end.
    const [x1, y1, x2, y2] = CHAPTER_OUT_EASE;
    expect(y1).toBe(0);
    expect(y2).toBe(1);
    expect(x1 + x2).toBeCloseTo(1, 10);
    // A room leg still uses the strong reveal ease.
    const room = droneScaleKeyframes('forward', false, false, false);
    expect(room.eases).toEqual([DRONE_IN_EASE, DRONE_OUT_EASE]);
    expect(CHAPTER_COPY_AT).toBeGreaterThan(CUT_AT);
  });

  it('the photo follows the journey (flips at the pass-through, set on leg completion)', () => {
    // pool -> "Step inside." doorway: the photo flips to the
    // living-room shot at the pass-through (the cut, mid-leg), and
    // completing the chapter leg confirms it; completing the room
    // leg lands on it.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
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

  it('back and nav jumps move the photo on landing', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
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
    // forward legs, so the drone flies in deep and reveals on each
    // leg. The photo is keyed by shot (see Flight.tsx), so each
    // leg mounts a fresh photo element and the zoom restarts
    // cleanly at the leg boundary — the zoom can never stall at 1
    // and leave a leg with no motion ('nhảy loạn xạ' on a phone).
    // Pool → living is different: its second leg shows the same
    // photo, so there is no pass-through there, only a drift.
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
    const flying = flightReducer(atLiving, { type: 'advance' });
    expect(flying.flight?.shots).toEqual([4, 5]);
    // Leg 0 changes the photo (living-room → hallway).
    expect(SCENES[4].img).not.toBe(SCENES[3].img);
    // Leg 1 changes the photo again (hallway → suite).
    expect(SCENES[5].img).not.toBe(SCENES[4].img);
    // Pool → living, by contrast: leg 1 is the same photo.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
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
    // dark stage shows at the edges — a flicker. The drone flies
    // in (up to the peak) and reveals (back to 1); it never goes
    // below 1.
    for (const s of [
      DRONE_PEAK_DESKTOP,
      DRONE_PEAK_MOBILE,
      DRONE_PEAK_BACK,
      DRONE_PEAK_BACK_MOBILE,
      ZOOM_SAME_PHOTO,
    ]) {
      expect(s).toBeGreaterThanOrEqual(1);
    }
    // And the keyframes themselves never dip below 1 anywhere.
    for (const kf of [
      droneScaleKeyframes('forward', false, false),
      droneScaleKeyframes('forward', false, true),
      droneScaleKeyframes('back', false, false),
      droneScaleKeyframes('back', false, true),
      droneScaleKeyframes('forward', true, false),
    ]) {
      for (let i = 0; i <= 100; i++) {
        expect(keyframeValueAt(kf.values, kf.times, i / 100)).toBeGreaterThanOrEqual(1);
      }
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
