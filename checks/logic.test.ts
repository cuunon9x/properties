// Pure-logic checks: the locked click-driven flight state machine,
// scene journey integrity, nav targets, reserve details, and that
// every referenced photo exists — and is light. No DOM needed.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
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
  CUT_AT,
  DISSOLVE_MS,
  DRIFT_EASE,
  DRIFT_Z,
  FAR_RX,
  FAR_SCALE,
  FAR_Z,
  IN_EASE,
  LEG_MS,
  OPACITY_INCOMING,
  OPACITY_OUTGOING,
  OUT_EASE,
  PEAK,
  PEAK_Z,
  PERSPECTIVE_PX,
  PHOTO_SIZE,
  PULLBACK_AT,
  REST_Z,
  STOPS,
  ZOOM_SAME_PHOTO,
  apparentCoverage,
  chapterBefore,
  coverageAt,
  flightReducer,
  initialFlightState,
  isStop,
  keyframeValueAt,
  nextStop,
  planAdvance,
  planDirect,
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
    const plan = planAdvance(0)!;
    expect(plan.shots).toEqual([1]);
    expect(plan.destination).toBe(1);
    expect(plan.from).toBe(0);
    const s = flightReducer(initialFlightState, { type: 'start', plan });
    expect(s.flight?.shots).toEqual([1]);
    expect(s.outgoing).toBe(0);
  });

  it('advance from the pool passes through the "Step inside." pass-through into the living room', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const plan = planAdvance(1)!;
    expect(plan.shots).toEqual([2, 3]);
    expect(plan.destination).toBe(3);
    expect(chapterBefore(3)).toBe(2);
    const s = flightReducer(atPool, { type: 'start', plan });
    expect(s.flight?.shots).toEqual([2, 3]);
  });

  it('a chapter leg lands on the room when it completes', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const flying = flightReducer(atPool, { type: 'start', plan: planAdvance(1)! });
    const mid = flightReducer(flying, { type: 'completeLeg' });
    expect(mid.flight?.legIndex).toBe(1);
    expect(mid.outgoing).toBe(2);
    const landed = flightReducer(mid, { type: 'completeLeg' });
    expect(landed.current).toBe(3);
    expect(landed.flight).toBeNull();
    expect(landed.outgoing).toBeNull();
  });

  it('advance from the living room flies straight into the suite — the "Further in." pass-through shows the suite photo, not a hallway', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
    const plan = planAdvance(3)!;
    expect(plan.shots).toEqual([4, 5]);
    expect(plan.destination).toBe(5);
    // The "Further in." pass-through now shows the suite photo:
    // leg 0 changes the photo (living-room → master-suite) and
    // leg 1 is the same photo (a drift into the room). There is no
    // dark hallway leg in between anymore.
    expect(SCENES[4].img).toBe('master-suite.webp');
    expect(SCENES[4].img).toBe(SCENES[5].img);
    const s = flightReducer(atLiving, { type: 'start', plan });
    expect(s.flight?.shots).toEqual([4, 5]);
  });

  it('advance from the suite flies straight to the reserve panel', () => {
    const atSuites: FlightState = { current: 5, flight: null, outgoing: null, photo: 5, dissolve: null };
    const plan = planAdvance(5)!;
    expect(plan.shots).toEqual([6]);
    const s = flightReducer(atSuites, { type: 'start', plan });
    expect(s.flight?.shots).toEqual([6]);
  });

  it('advance at the reserve panel does nothing', () => {
    expect(planAdvance(6)).toBeNull();
  });

  it('a click during a flight is ignored', () => {
    // The flight sequence is the only thing that dispatches
    // `start`, and it guards itself — but the reducer also refuses
    // a second `start` while a flight is in progress, so a rapid
    // second click can never start a second sequence.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const flying = flightReducer(atPool, { type: 'start', plan: planAdvance(1)! });
    expect(flightReducer(flying, { type: 'start', plan: planAdvance(1)! })).toBe(flying);
    expect(flightReducer(flying, { type: 'start', plan: planDirect(1, 3)! })).toBe(flying);
  });

  it('back flies straight to the previous room, skipping chapters', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3, dissolve: null };
    const plan = planDirect(3, 1)!;
    expect(plan.shots).toEqual([1]);
    expect(plan.destination).toBe(1);
    expect(plan.from).toBe(3);
    const s = flightReducer(atLiving, { type: 'start', plan });
    expect(s.flight?.shots).toEqual([1]);
    expect(planDirect(5, 3)!.shots).toEqual([3]);
  });

  it('back at the tower does nothing', () => {
    // There is no previous stop, and a direct plan to the room
    // you are in (or to a non-stop) is null.
    expect(prevStop(0)).toBeNull();
    expect(planDirect(0, 0)).toBeNull();
    expect(planDirect(0, 2)).toBeNull();
  });

  it('a nav jump flies directly to the room, with no chapter in between', () => {
    const plan = planDirect(0, 5)!;
    expect(plan.shots).toEqual([5]);
    const back = planDirect(5, 0)!;
    expect(back.shots).toEqual([0]);
  });

  it('a nav jump to the room you are in does nothing', () => {
    expect(planDirect(3, 3)).toBeNull();
  });

  it('jump moves instantly (reduced motion)', () => {
    const s = flightReducer(initialFlightState, { type: 'jump', target: 5 });
    expect(s.current).toBe(5);
    expect(s.flight).toBeNull();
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
  it('one flight, one speed: every leg lasts 1600ms', () => {
    // The rewrite has a single duration for every leg — rooms and
    // chapters alike — so the flight has one steady rhythm. No
    // chapter-specific timing, no mobile timing.
    expect(LEG_MS).toBe(1600);
  });

  it('the drone flies in to 1.5x, then zooms out to reveal', () => {
    // A photo-change leg flies in (scale 1 → 1.5), passes through
    // at the peak, and reveals by zooming out to 1. 1.5x is gentle
    // enough not to feel like a lunge on a portrait phone (at
    // 1.8x the pool photo zoomed so tight the crop went very
    // narrow), and the 280ms dissolve — not the zoom depth — is
    // what masks the content change now. One peak for every screen
    // and every direction. The sequence animates the scale
    // directly (fly-in then reveal), so the shape of the flight
    // is: 1 → PEAK over the first half of the leg, PEAK → 1 over
    // the second half — and the two halves add up to exactly one
    // leg.
    expect(PEAK).toBe(1.5);
    expect(CUT_AT).toBe(0.5);
    const flyInMs = LEG_MS * CUT_AT;
    const revealMs = LEG_MS * (1 - CUT_AT);
    expect(flyInMs).toBe(800);
    expect(revealMs).toBe(800);
    expect(flyInMs + revealMs).toBe(LEG_MS);
    // The scale only rises to the peak, then only falls.
    const values = [1, PEAK, 1];
    const times = [0, CUT_AT, 1];
    expect(keyframeValueAt(values, times, 0)).toBe(1);
    expect(keyframeValueAt(values, times, CUT_AT)).toBe(PEAK);
    expect(keyframeValueAt(values, times, 1)).toBe(1);
    let prev = 1;
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      const v = keyframeValueAt(values, times, t);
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
    // most abstract. The fly-in ends and the reveal begins there.
    expect(CUT_AT).toBe(0.5);
    const values = [1, PEAK, 1];
    const times = [0, CUT_AT, 1];
    expect(keyframeValueAt(values, times, CUT_AT)).toBe(PEAK);
    // A same-photo leg has no peak and no swap — it only drifts.
    expect(ZOOM_SAME_PHOTO).toBe(1.06);
  });

  it('the pass-through is a short dissolve, not a hard cut', () => {
    // At the peak the incoming shot begins dissolving in over the
    // outgoing shot (a second photo layer fading in), and only
    // after the dissolve does the base photo flip. A hard src flip
    // at the peak read as a visible cut on the user's iPhone:
    // the content change was not masked, so the room appeared
    // suddenly — 'loạn y nguyên' on every previous version. A
    // stale dissolve (a timer firing after its leg finished) is a
    // no-op, and a dissolve on a same-photo leg changes nothing.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const flying = flightReducer(atPool, { type: 'start', plan: planAdvance(1)! });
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

  it('the dissolve is short and fits inside the second half of the leg', () => {
    // The dissolve (~280ms) is long enough to read as a smooth
    // content change (not a cut) and short enough that it never
    // lingers as a double-exposure (the long crossfade that
    // flickered before). It must fit inside the second half of
    // the leg (1600ms * 0.5 = 800ms), with the reveal still to
    // run after it.
    expect(DISSOLVE_MS).toBeGreaterThanOrEqual(250);
    expect(DISSOLVE_MS).toBeLessThanOrEqual(300);
    expect(DISSOLVE_MS).toBeLessThan(LEG_MS * (1 - CUT_AT));
  });

  it('the fly-in accelerates and the reveal decelerates', () => {
    // The fly-in is an ease-in (it starts flat, y1 = 0, so the
    // camera picks up speed as it approaches the building) and
    // the reveal is an ease-out (it ends flat, y2 = 1, so the
    // drone slows as it arrives and the room is revealed gently).
    // They are different eases for the two halves of the flight.
    expect(IN_EASE[1]).toBe(0);
    expect(OUT_EASE[3]).toBe(1);
    expect(IN_EASE).not.toEqual(OUT_EASE);
    // The same-photo drift is a gentle symmetric ease-in-out.
    const [x1, y1, x2, y2] = DRIFT_EASE;
    expect(y1).toBe(0);
    expect(y2).toBe(1);
    expect(x1 + x2).toBeCloseTo(1, 10);
  });

  it('the chapter line comes in after the pass-through', () => {
    // The chapter line ('Step inside.', 'Further in.') fades in
    // AFTER the pass-through (CHAPTER_COPY_AT > CUT_AT), so the
    // text fade never competes with the photo zoom and the swap at
    // the same instant.
    expect(CHAPTER_COPY_AT).toBeGreaterThan(CUT_AT);
  });

  it('the photo follows the journey (flips at the pass-through, set on leg completion)', () => {
    // pool -> "Step inside." doorway: the photo flips to the
    // living-room shot at the pass-through (the cut, mid-leg), and
    // completing the chapter leg confirms it; completing the room
    // leg lands on it.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1, dissolve: null };
    const flying = flightReducer(atPool, { type: 'start', plan: planAdvance(1)! });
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
    const back = flightReducer(atLiving, { type: 'start', plan: planDirect(3, 1)! });
    expect(back.photo).toBe(3);
    const landedBack = flightReducer(back, { type: 'completeLeg' });
    expect(landedBack.current).toBe(1);
    expect(landedBack.photo).toBe(1);
    const jumped = flightReducer(initialFlightState, { type: 'jump', target: 5 });
    expect(jumped.photo).toBe(5);
    expect(jumped.current).toBe(5);
  });

  it('the living → suite flight has one photo-change leg and one same-photo drift — no hallway', () => {
    // Living → suite used to pass through the hallway: both legs
    // changed the photo (living-room → hallway → suite), and the
    // dark hallway sat on screen for ~2s between two bright rooms,
    // reading as a black flash on the user's iPhone ('loạn'). Now
    // the "Further in." pass-through shows the suite photo
    // directly: leg 0 changes the photo (living-room →
    // master-suite) and leg 1 is the same photo (a drift into the
    // room), exactly like pool → living. No scene uses the hallway
    // photo anymore.
    const flying = planAdvance(3)!;
    expect(flying.shots).toEqual([4, 5]);
    // Leg 0 changes the photo (living-room → master-suite).
    expect(SCENES[4].img).not.toBe(SCENES[3].img);
    expect(SCENES[4].img).toBe('master-suite.webp');
    // Leg 1 is the same photo (master-suite → master-suite).
    expect(SCENES[5].img).toBe(SCENES[4].img);
    // No scene references the hallway photo.
    for (const s of SCENES) {
      expect(s.img).not.toBe('hallway.webp');
    }
    // Pool → living, by contrast: leg 1 is the same photo.
    const poolFlying = planAdvance(1)!;
    expect(poolFlying.shots).toEqual([2, 3]);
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
    expect(PEAK).toBeGreaterThanOrEqual(1);
    expect(ZOOM_SAME_PHOTO).toBeGreaterThanOrEqual(1);
    // And the scale paths the sequence animates — 1 → PEAK → 1
    // on a photo-change leg, 1 → ZOOM_SAME_PHOTO on a same-photo
    // leg — never dip below 1 anywhere.
    for (const [values, times] of [
      [
        [1, PEAK, 1],
        [0, CUT_AT, 1],
      ],
      [
        [1, ZOOM_SAME_PHOTO],
        [0, 1],
      ],
    ] as const) {
      for (let i = 0; i <= 100; i++) {
        expect(keyframeValueAt(values, times, i / 100)).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('3D drone flight', () => {
  it('the stage carries a real perspective, in the 900–1200px range', () => {
    // A 2D zoom alone never felt like a drone — the user said so
    // plainly ('ko biết làm kiểu 3d drone à'). The depth comes
    // from a CSS perspective on the stage, and the photo flying
    // on translateZ under it. 1000px is the middle of the range:
    // strong enough to read as depth, gentle enough that the 3D
    // poses still cover the viewport (see the coverage test).
    expect(PERSPECTIVE_PX).toBe(1000);
    expect(PERSPECTIVE_PX).toBeGreaterThanOrEqual(900);
    expect(PERSPECTIVE_PX).toBeLessThanOrEqual(1200);
  });

  it('the 3D poses: rest hovered back and level, far deep and nose-down, peak right up against the photo', () => {
    // Rest (standing still): hovered a little back, level.
    expect(REST_Z).toBe(-150);
    // Far (the fly-in's wind-up keyframe): deep back, pitched down.
    expect(FAR_Z).toBe(-600);
    expect(FAR_RX).toBe(6);
    // Peak (the pass-through): right up against the photo, level.
    expect(PEAK_Z).toBe(0);
    // The far pose is deeper than rest, and the peak is the closest.
    expect(FAR_Z).toBeLessThan(REST_Z);
    expect(REST_Z).toBeLessThan(PEAK_Z);
    // The far scale equals the peak scale: the scale does not
    // change during the dive, so the dive's growth comes purely
    // from the perspective (translateZ) — the camera moving
    // forward, not a 2D zoom.
    expect(FAR_SCALE).toBe(PEAK);
    expect(FAR_SCALE).toBe(1.5);
  });

  it('the fly-in pulls back to the far pose, then dives to the peak', () => {
    // The fly-in is one keyframed move: live rest → far → peak,
    // with the far pose hit a quarter of the way in (~200ms
    // wind-up, then a ~600ms dive). The pull-back is part of the
    // fly-in, not a separate phase — it starts at the live pose,
    // so there is never a jump to the far pose.
    expect(PULLBACK_AT).toBe(0.25);
    expect(PULLBACK_AT).toBeGreaterThan(0);
    expect(PULLBACK_AT).toBeLessThan(CUT_AT);
    // The keyframe order: far is the deepest, peak is the closest.
    const zKeyframes = [REST_Z, FAR_Z, PEAK_Z];
    expect(zKeyframes[1]).toBeLessThan(zKeyframes[0]);
    expect(zKeyframes[2]).toBeGreaterThan(zKeyframes[1]);
    // The pitch rises to the far pose, then levels at the peak.
    const rxKeyframes = [0, FAR_RX, 0];
    expect(rxKeyframes[1]).toBeGreaterThan(rxKeyframes[0]);
    expect(rxKeyframes[2]).toBe(0);
    // The reveal returns to rest (z back, scale back, level).
    expect(REST_Z).toBeLessThan(PEAK_Z);
  });

  it('the same-photo drift only moves a little further in', () => {
    // Chapter → its room: a touch closer than rest, a touch
    // bigger, level. Still deeper than the peak, still covering.
    expect(DRIFT_Z).toBe(-100);
    expect(DRIFT_Z).toBeGreaterThan(REST_Z);
    expect(DRIFT_Z).toBeLessThan(PEAK_Z);
    expect(ZOOM_SAME_PHOTO).toBe(1.06);
  });

  it('every 3D pose covers the viewport — no dark edges, ever', () => {
    // Under a 1000px perspective, translateZ shrinks the photo
    // (z -150 → ~0.87×, z -600 → ~0.63×), so the poses only
    // cover because of the 124% overscan (inset -12%) and — at
    // the far pose — the 1.5× scale compensating the shrink.
    // Coverage ≥ 1 means the photo fills the viewport; < 1
    // would show the dark stage at the edges, which reads as a
    // flicker. This is the testable form of that guarantee.
    expect(PHOTO_SIZE).toBe(1.24);
    const poses: Array<[string, number, number]> = [
      ['rest', REST_Z, 1],
      ['far', FAR_Z, FAR_SCALE],
      ['peak', PEAK_Z, PEAK],
      ['same-photo end', DRIFT_Z, ZOOM_SAME_PHOTO],
    ];
    for (const [name, z, scale] of poses) {
      expect(apparentCoverage(z, scale), `${name} covers`).toBeGreaterThanOrEqual(1);
    }
    // And the far pose would NOT cover at scale 1 — that is why
    // the far scale is 1.5, not 1. (At scale 1 the photo would
    // shrink to ~78% and the stage would show.)
    expect(apparentCoverage(FAR_Z, 1)).toBeLessThan(1);
    // Sanity: the perspective factor itself is 1 at z = 0.
    expect(apparentCoverage(0, 1)).toBeCloseTo(PHOTO_SIZE, 10);
  });

  it('the CSS carries the perspective and the overscan', () => {
    // The 3D only exists if the stage has the perspective and
    // the photo has the overscan the coverage math assumes. Read
    // the stylesheet (like the photo-exists checks read the
    // assets) so a CSS edit that drops either one fails here.
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toContain('perspective: 1000px');
    expect(css).toContain('inset: -12%');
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

  it('every scene photo is light — downscaled for a phone GPU', () => {
    // The rewrite downscaled the photos from 1920×1280 (~500KB)
    // to 1200×800 (~80–125KB): scaling a 500KB bitmap in real
    // time dropped frames on the user's iPhone, which read as
    // chaos ('loạn y nguyên') on every previous version. A photo
    // over 200KB means the heavy originals came back.
    for (const s of SCENES) {
      const size = statSync(join(ASSETS, s.img)).size;
      expect(size, `${s.img} is light`).toBeLessThanOrEqual(200 * 1024);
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
