// Locked, click-driven camera flight — state machine + navigation.
//
// The SARAB site is a LOCKED page (no scroll): one fixed viewport.
// The user clicks (or presses a key) and the camera flies INTO the
// next room like a DRONE. The journey is a sequence of stops; the
// chapter lines ('Step inside.', 'Further in.') are pass-through
// beats inside the flight into a room, not stops of their own. Nav
// links jump directly to a stop. A flight in progress ignores extra
// clicks, so rapid clicking cannot queue up broken states.
//
// This is a SECOND from-scratch rewrite (2026-12-07). The first
// rewrite (light 1200px photos, one peak 1.8x, one leg 1600ms, a
// dissolve at the pass-through) fixed the photo weight and the
// visible swap — but the user still reported, on the rebuilt
// version: 'click lần 1 ổn click lần 2-3 fail' — the FIRST click
// flies fine, the SECOND and THIRD clicks FAIL. That symptom
// points at the flight MECHANISM, not at zoom, duration, dissolve
// or photo weight: the old mechanism ran on two coupled clocks
// that could only stay in step for one leg —
//   * a `useAnimationControls` + `useMotionValue` zoom, driven by
//     React effects keyed on the leg (`incoming`) and on the
//     dissolve, with a Phase 1 `start()` and a Phase 2 `start()`
//     that had to fire in the right order on every leg, and
//   * an async leg driver (another effect) that slept through the
//     leg and dispatched dissolve / cut / completeLeg on timers.
// The two halves communicated only through React state, so after
// the first leg the controls or the driver could be left in a
// state where the next leg never started properly — and on the
// user's iPhone that is exactly what happened: leg 1 flew, legs
// 2–3 did not.
//
// The fix is to have ONE mechanism instead of two: the flight is
// a single self-contained async sequence, run directly by the
// click handler. Each click runs one sequence, start to finish,
// and the sequence awaits each phase before starting the next:
//   - fly in (scale 1 → 1.5, ease-in) — `await animate(...)`,
//   - pass through (decode-gated dissolve, ~280ms) — the next
//     room fades in over the current one while the reveal starts,
//   - reveal (scale 1.5 → 1, ease-out) — `await` it,
//   - complete the leg, then the next leg, until the flight lands.
// There is no driver effect and no animation-controls object left
// to get stuck: `animate()` is the standalone Motion function
// (the same one the -VERSE flights use), called fresh for every
// phase, awaited to completion, each time starting from the LIVE
// scale (`scaleMV.get()`), so a leg boundary can never snap and a
// later leg cannot inherit a stale animation. A click during a
// flight is ignored three ways (the handler guard, the reducer's
// `start` guard, and the sequence's own running flag), so rapid
// clicking cannot start a second sequence.
//
// One flight, one speed, one peak — now in 3D (2026-12-07). The
// user said it plainly after the hallway removal: 'Vẫn loạn, ko
// biết làm kiểu 3d drone à' — still chaotic, can't you do a 3D
// drone? Every version so far was only a 2D ZOOM (a flat photo
// getting bigger), and a 2D zoom, however smooth, never feels like
// a camera flying through space — which is why it kept reading as
// 'loạn'. So the flight is now a REAL 3D move: the stage carries
// a CSS perspective (1000px, see index.css) and the photo flies
// on translateZ + scale + rotateX at once. The camera moves
// FORWARD through space (translateZ -600 → 0 under perspective),
// pitches down as it rears back (rotateX 0 → 6°), then levels as
// it dives — and the apparent growth comes from the perspective,
// not the scale. See the 3D constants (PERSPECTIVE_PX, REST_Z,
// FAR_Z, FAR_SCALE, FAR_RX, PEAK_Z, PULLBACK_AT) and
// `apparentCoverage` for the coverage guarantee.
//   - Every leg lasts LEG_MS (1600ms). Rooms and chapters alike.
//   - Every photo-change leg flies in 3D to the peak and reveals
//     back to rest. At the peak the image is still recognisable,
//     so the DISSOLVE — not the zoom depth — is what masks the
//     content change.
//   - FLY IN (first half): a keyframed 3D move — from the live
//     rest pose it pulls back to the far pose (z -600, scale 1.5,
//     pitched down 6°, ~200ms wind-up), then dives to the peak
//     (z 0, scale 1.5, level), ease-in, so the camera picks up
//     speed as it approaches the building.
//   - PASS THROUGH (at the peak, the midpoint): the next room
//     DISSOLVES in over the current one (~280ms): a second photo
//     layer fades in while both keep the same 3D transform. The
//     dissolve is short on purpose — a long crossfade lingered as
//     a muddy double-exposure. Outside the dissolve window there
//     is one photo, so no double-exposure can linger. The dissolve
//     is gated on the incoming photo being decoded, so it never
//     starts on a photo that is not ready.
//   - REVEAL (second half): the next room pulls back to its rest
//     hover (z 0 → -150, scale 1.5 → 1, level), ease-out, so the
//     drone slows as it arrives and the room is revealed gently.
//     The reveal starts when the dissolve starts (so it overlaps
//     the dissolve and the leg stays 1600ms).
//   - A same-photo leg (chapter → its room) only drifts a little
//     further in — the photo is already the right one.
// The overlay (scrim + copy) dissolves with a no-dip crossfade —
// it is a tint and text, not a photo — so the text never dims the
// frame. There is no blur filter anywhere, so the flight stays
// crisp.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { animate, useMotionValue, type MotionValue } from 'motion/react';
import { SCENES, sceneById } from '../data/scenes';
import { asset } from './assets';

/**
 * Decode the photo at `url` (a full asset URL, as the <img> src).
 * Resolves when the bitmap is ready. Never rejects: a failed decode
 * (or a browser without decode(), like jsdom) resolves immediately,
 * so awaiting it can never hang the flight. Each call is independent
 * (a fresh Image), so a test can stub decode() freely.
 */
export function decodePhoto(url: string): Promise<void> {
  return new Promise<void>((resolve) => {
    try {
      const img = new Image();
      img.src = url;
      if (typeof img.decode === 'function') {
        img.decode().then(
          () => resolve(),
          () => resolve(),
        );
      } else {
        resolve();
      }
    } catch {
      resolve();
    }
  });
}

/** One leg, every leg: 1600ms. Rooms and chapters alike — no
    special timing, so the flight has one steady rhythm. */
export const LEG_MS = 1600;

/** The pass-through point: the fraction of the leg at which the
    photo is at its peak and the next room dissolves in. */
export const CUT_AT = 0.5;

/**
 * The pass-through dissolve: how long the incoming photo fades in
 * over the outgoing photo at the peak. ~280ms — long enough to read
 * as a smooth content change (not a cut) and short enough that it
 * never lingers as a muddy double-exposure. It fits inside the
 * second half of the leg (1600ms * 0.5 = 800ms), with the reveal
 * still to run after it. Gated on the incoming photo being decoded,
 * so it never starts on a photo that is not ready — no black or
 * empty frame.
 */
export const DISSOLVE_MS = 280;

/**
 * The drone's peak: how far the camera flies in before passing
 * through. 1.5x — gentle enough not to feel like a lunge on a
 * portrait phone (at 1.8x the pool photo zoomed so tight the crop
 * went very narrow), and the 280ms dissolve — not the zoom depth
 * — is what masks the content change now, so 1.5x is enough.
 * Light enough for a phone GPU now that the photos are 1200×800.
 * One peak for every screen and every direction: no
 * mobile/desktop branching, no shallower back peak.
 */
export const PEAK = 1.5;

/**
 * The 3D drone flight (2026-12-07): the user said it plainly —
 * every version so far was only a 2D ZOOM (a flat photo getting
 * bigger), not a 3D drone. A 2D zoom, however smooth, never feels
 * like a camera flying through space, which is why it kept
 * reading as 'loạn'. So the flight is now a REAL 3D move: the
 * stage has a CSS perspective (see index.css, PERSPECTIVE_PX)
 * and the photo flies on three transform values at once —
 * translateZ (depth), scale, and rotateX (camera pitch). When
 * translateZ moves forward under perspective, the image grows
 * because the CAMERA moved, not because it was scaled — that is
 * the depth the 2D zoom could never give.
 *
 * The poses (all in the photo's own transform, bound in
 * Flight.tsx):
 *   - REST (standing still in a room): z = REST_Z (-150px),
 *     scale 1, rotateX 0. The camera hovers a little back from
 *     the photo, level.
 *   - FAR (the fly-in's wind-up keyframe): z = FAR_Z (-600px),
 *     scale FAR_SCALE (1.5), rotateX FAR_RX (6°). Far away and
 *     pitched slightly down, like a drone rearing back and
 *     nosing down before it dives.
 *   - PEAK (the pass-through, the leg midpoint): z = PEAK_Z
 *     (0px), scale PEAK (1.5), rotateX 0. Right up against the
 *     photo, level — the camera has arrived at the building.
 * The fly-in is ONE keyframed animate() per value (times
 * [0, PULLBACK_AT, 1]): it starts at the LIVE values (the rest
 * pose — no jump), pulls back to the far pose (the wind-up,
 * ~200ms), then dives to the peak. The reveal runs the peak back
 * to rest (z 0 → -150, scale 1.5 → 1, rotateX 0), so the camera
 * pulls back slightly and settles. A same-photo leg only drifts
 * a little further in (z → DRIFT_Z, scale → ZOOM_SAME_PHOTO).
 *
 * WHY FAR_SCALE is 1.5, not 1: under a 1000px perspective,
 * translateZ(-600px) shrinks the photo to 1000/1600 = 0.625× of
 * its size. At scale 1 the photo would cover only ~78% of the
 * viewport and the dark stage would show at the edges — a
 * flicker. Scale 1.5 compensates (0.625 × 1.5 ≈ 0.94, times the
 * 124% overscan = ~116% coverage), so the photo stays covering.
 * And because the far scale EQUALS the peak scale (1.5), the
 * scale does not change at all during the dive — every bit of
 * the apparent growth from far to peak comes from the
 * perspective (translateZ), i.e. from the camera moving forward.
 * That is the whole point: the growth is 3D motion, not 2D zoom.
 * The overscan (see .photo in index.css, inset -12% = 124%)
 * is sized so every pose covers: rest ≈108%, far ≈116%,
 * peak ≈186%, same-photo end ≈120% (all ≥ 100%).
 * See `apparentCoverage` and its test.
 */
export const PERSPECTIVE_PX = 1000;
/** The camera's rest depth: a little back from the photo. */
export const REST_Z = -150;
/** The fly-in's far keyframe: deep back, before the dive. */
export const FAR_Z = -600;
/** Scale at the far keyframe: equals PEAK (see above — it
    compensates the perspective shrink, so the dive's growth is
    pure translateZ). */
export const FAR_SCALE = 1.5;
/** Camera pitch at the far keyframe: 6° nose-down. */
export const FAR_RX = 6;
/** translateZ at the peak: right up against the photo. */
export const PEAK_Z = 0;
/** Where the fly-in hits the far pose (fraction of the fly-in):
    0.25 = a ~200ms wind-up, then a ~600ms dive. */
export const PULLBACK_AT = 0.25;
/** Same-photo drift depth: a little further in than rest. */
export const DRIFT_Z = -100;
/** The photo's CSS size as a fraction of the viewport
    (inset -12% in index.css = 124%). Must match the CSS, or the
    coverage math in `apparentCoverage` is wrong. */
export const PHOTO_SIZE = 1.24;

/**
 * Apparent coverage of the viewport by the photo at a 3D pose:
 * the photo's CSS size (PHOTO_SIZE) times the perspective factor
 * (PERSPECTIVE_PX / (PERSPECTIVE_PX - z)) times the scale. ≥ 1
 * means the photo covers the viewport (no dark edges showing);
 * < 1 means the stage would show through — a flicker. The
 * poses are chosen so every one covers (see the constants
 * above); this is the testable form of that guarantee.
 */
export function apparentCoverage(z: number, scale: number): number {
  return PHOTO_SIZE * (PERSPECTIVE_PX / (PERSPECTIVE_PX - z)) * scale;
}

/** Same-photo leg (chapter → its room): the photo is already
    there, so it only drifts a little further in. */
export const ZOOM_SAME_PHOTO = 1.06;

/** The -VERSE flight ease: fast out, long soft settle. Kept for
    the reserve panel and copy; the PHOTO uses the drone eases. */
export const FLIGHT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/** The drone fly-in ease: an accelerating ease-in, so the camera
    picks up speed as it approaches the building. */
export const IN_EASE: [number, number, number, number] = [0.42, 0, 1, 1];

/** The drone reveal ease: a decelerating ease-out, so the drone
    slows as it arrives and the room is revealed gently. */
export const OUT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/** The same-photo drift ease: a gentle symmetric ease-in-out. */
export const DRIFT_EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];

/**
 * The chapter line ('Step inside.', 'Further in.') fades in this
 * far into its leg (fraction 0–1). It starts AFTER the
 * pass-through, so the text fade never competes with the photo
 * zoom and the swap at the same instant — the photo animation has
 * the frame to itself during the fly-in and the swap, and the line
 * appears during the reveal.
 */
export const CHAPTER_COPY_AT = 0.65;

/** Linear interpolation of a keyframed value at leg progress `t`
    (0–1). The easing only reshapes the curve, not the endpoints. */
export function keyframeValueAt(values: number[], times: number[], t: number): number {
  if (t <= times[0]) return values[0];
  for (let i = 0; i < times.length - 1; i++) {
    if (t <= times[i + 1]) {
      const span = times[i + 1] - times[i];
      const p = span === 0 ? 0 : (t - times[i]) / span;
      return values[i] + (values[i + 1] - values[i]) * p;
    }
  }
  return values[values.length - 1];
}

/**
 * Overlay hand-off (the OVERLAY only — scrim + copy — not the
 * photo). A no-dip crossfade: the incoming overlay is fully
 * opaque before the outgoing leaves, so the frame never dims.
 * The PHOTO has its own short dissolve at the pass-through (see
 * DISSOLVE_MS). Outside that window there is a single photo, so
 * no double-exposure can linger.
 */
export const OPACITY_INCOMING: { values: number[]; times: number[] } = {
  values: [0, 0, 1],
  times: [0, 0.25, 0.6],
};
export const OPACITY_OUTGOING: { values: number[]; times: number[] } = {
  values: [1, 1, 0],
  times: [0, 0.6, 0.9],
};

/**
 * Combined overlay coverage for a pair of opacity keyframe sets at
 * leg progress `t`: the incoming layer (on top) plus whatever of
 * the outgoing shows through it. 1 means the overlay is fully
 * present; below 1 the stage shows through and the flight dims.
 * (This is about the overlay — scrim + copy — only. The photo is
 * always fully opaque, so its coverage is 1 by construction.)
 */
export function coverageAt(
  incoming: { values: number[]; times: number[] },
  outgoing: { values: number[]; times: number[] },
  t: number,
): number {
  const inc = keyframeValueAt(incoming.values, incoming.times, t);
  const out = keyframeValueAt(outgoing.values, outgoing.times, t);
  return inc + (1 - inc) * out;
}

/** Scene indexes the user can land on, in journey order:
    tower, pool, living room, master suite, reserve panel. */
export const STOPS: number[] = [0, 1, 3, 5, 6];

/** The chapter scene that opens the door into a stop. */
const CHAPTER_BEFORE: Record<number, number> = { 3: 2, 5: 4 };

export function isStop(index: number): boolean {
  return STOPS.includes(index);
}

export function isChapterScene(index: number): boolean {
  return SCENES[index]?.kind === 'chapter';
}

/** The chapter (if any) that opens the door into stop `index`. */
export function chapterBefore(stop: number): number | null {
  return CHAPTER_BEFORE[stop] ?? null;
}

/** The next stop after `current`, or null at the end (reserve). */
export function nextStop(current: number): number | null {
  const i = STOPS.indexOf(current);
  return i >= 0 && i < STOPS.length - 1 ? STOPS[i + 1] : null;
}

/** The previous stop before `current`, or null at the tower. */
export function prevStop(current: number): number | null {
  const i = STOPS.indexOf(current);
  return i > 0 ? STOPS[i - 1] : null;
}

/** The stop scene index for a nav id, or null if it is not a stop. */
export function stopSceneForId(id: string): number | null {
  const scene = sceneById(id);
  if (!scene) return null;
  const index = SCENES.indexOf(scene);
  return isStop(index) ? index : null;
}

export interface FlightPlan {
  /** Shots in order: a chapter beat first when the stop has one. */
  shots: number[];
  legIndex: number;
  destination: number;
  /** The stop the flight leaves from (== current at plan time). */
  from: number;
}

/**
 * The plan for stepping forward from `current` to the next stop
 * (the click / Right key): the chapter beat first when the
 * destination has one ('Step inside.' before the living room,
 * 'Further in.' before the suite). Null at the end (reserve).
 */
export function planAdvance(current: number): FlightPlan | null {
  const next = nextStop(current);
  if (next === null) return null;
  const chapter = chapterBefore(next);
  const shots = chapter !== null ? [chapter, next] : [next];
  return { shots, legIndex: 0, destination: next, from: current };
}

/**
 * The plan for flying directly to `target` (back, or a nav jump):
 * one leg, no chapter beat in between — a back flight skips the
 * chapters, and a nav jump flies straight to its room. Null when
 * the target is not a stop, or is the room you are already in.
 */
export function planDirect(current: number, target: number): FlightPlan | null {
  if (!isStop(target) || target === current) return null;
  return { shots: [target], legIndex: 0, destination: target, from: current };
}

export interface FlightState {
  /** The stop the user is standing in (a scene index). */
  current: number;
  /** The flight in progress, or null when standing still. */
  flight: FlightPlan | null;
  /** The shot fading out during a flight, or null. */
  outgoing: number | null;
  /** The scene whose photo the base photo element shows. At the
      pass-through the incoming shot first dissolves in over it
      (see `dissolve`); when the dissolve completes the base flips
      to the incoming shot, so the element shows the next room as
      it zooms out to reveal it. When a leg completes it is the
      shot that leg revealed. */
  photo: number;
  /** The shot dissolving in at the pass-through, or null when no
      dissolve is running. While set, the stage renders a second
      photo layer (this shot) fading in over the base photo; the
      base flips to it when the dissolve completes (the `cut`
      action) and this clears. Null outside the dissolve window,
      so the stage shows a single photo everywhere else. */
  dissolve: number | null;
}

export const initialFlightState: FlightState = {
  current: 0,
  flight: null,
  outgoing: null,
  photo: 0,
  dissolve: null,
};

export type FlightAction =
  | { type: 'start'; plan: FlightPlan }
  | { type: 'completeLeg' }
  | { type: 'dissolve'; legIndex: number }
  | { type: 'cut'; legIndex: number }
  | { type: 'jump'; target: number };

/**
 * Pure state machine for the locked flight. The flight sequence
 * (see `useFlight`) is the only thing that dispatches `start` /
 * `dissolve` / `cut` / `completeLeg`, in order, one leg at a time
 * — so the `start` guard (ignore while flying) and the legIndex
 * guards (ignore a dissolve/cut for the wrong leg) are belt and
 * braces against a second sequence ever starting mid-flight.
 */
export function flightReducer(state: FlightState, action: FlightAction): FlightState {
  switch (action.type) {
    case 'start': {
      if (state.flight) return state;
      return { ...state, flight: action.plan, outgoing: state.current };
    }
    case 'completeLeg': {
      const flight = state.flight;
      if (!flight) return state;
      if (flight.legIndex < flight.shots.length - 1) {
        // The leg just revealed its shot: the base already flipped
        // to it at the cut (after the dissolve), so the next leg
        // starts from it. Any dissolve is over by now; clear it so
        // the next leg starts with a single photo.
        return {
          ...state,
          flight: { ...flight, legIndex: flight.legIndex + 1 },
          outgoing: flight.shots[flight.legIndex],
          photo: flight.shots[flight.legIndex],
          dissolve: null,
        };
      }
      // Landed: the base is the destination room.
      return {
        ...state,
        current: flight.destination,
        flight: null,
        outgoing: null,
        photo: flight.destination,
        dissolve: null,
      };
    }
    case 'dissolve': {
      const flight = state.flight;
      // A dissolve for the wrong leg must be a no-op — otherwise
      // it would fade a photo in mid-way through the next leg.
      if (!flight || flight.legIndex !== action.legIndex) return state;
      const shot = flight.shots[flight.legIndex];
      // A same-photo leg (chapter → its room) shows the same
      // image either way, so there is nothing to dissolve in.
      if (SCENES[shot].img === SCENES[state.photo].img) return state;
      return { ...state, dissolve: shot };
    }
    case 'cut': {
      const flight = state.flight;
      // A cut for the wrong leg must be a no-op — otherwise it
      // would flip the photo mid-way through the next leg.
      if (!flight || flight.legIndex !== action.legIndex) return state;
      const shot = flight.shots[flight.legIndex];
      // The dissolve (if one ran) is over: the base takes over
      // the incoming shot and the dissolve layer unmounts. A
      // same-photo leg (chapter → its room) shows the same image
      // either way, so there is nothing to flip.
      if (SCENES[shot].img === SCENES[state.photo].img) return state;
      return { ...state, photo: shot, dissolve: null };
    }
    case 'jump': {
      if (!isStop(action.target)) return state;
      return {
        current: action.target,
        flight: null,
        outgoing: null,
        photo: action.target,
        dissolve: null,
      };
    }
  }
}

export interface FlightController {
  /** The stop the user is standing in (a scene index). */
  current: number;
  /** The shot currently on screen (== current when standing still). */
  incoming: number;
  /** The shot fading out during a flight, or null. */
  outgoing: number | null;
  flying: boolean;
  /** Duration of the leg in progress, ms (0 when standing still). */
  legMs: number;
  /** The scene whose photo the base photo element shows. It
      flips to the incoming shot at the cut, after the dissolve. */
  photo: number;
  /** The shot dissolving in at the pass-through, or null when no
      dissolve is running. While set, the stage renders a second
      photo layer (this shot) fading in over the base photo. */
  dissolve: number | null;
  /** The photo's live scale, driven by the flight sequence
      (standalone `animate()` calls on this value — not by React
      props, not by animation controls). The photo element binds
      it in its style, together with zMV and rxMV. */
  scaleMV: MotionValue<number>;
  /** The photo's live depth (translateZ, px), driven by the
      flight sequence alongside scaleMV. REST_Z (-150) at rest,
      FAR_Z (-600) at the fly-in's wind-up keyframe, PEAK_Z (0)
      at the peak. Bound as `z` in the photo element's style,
      under the stage's perspective — this is what makes the
      flight 3D: the camera moves forward through space, and the
      perspective (not the scale) grows the image. */
  zMV: MotionValue<number>;
  /** The photo's live camera pitch (rotateX, degrees), driven
      by the flight sequence alongside scaleMV. 0 at rest and at
      the peak, FAR_RX (6°) at the fly-in's wind-up keyframe —
      the drone nosing down as it rears back, then levelling as
      it dives. Bound as `rotateX` in the photo element's style. */
  rxMV: MotionValue<number>;
  /** The dissolve layer's live opacity, driven by the flight
      sequence. 0 when no dissolve is running. */
  dissolveMV: MotionValue<number>;
  /** Fly into the next room (ignored while flying / at the end). */
  advance: () => void;
  /** Fly back to the previous room (ignored while flying / at the tower). */
  back: () => void;
  /** Fly directly to a nav stop (tower / living / suites / reserve). */
  goToScene: (id: string) => void;
}

/** True when the user prefers reduced motion. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/**
 * The locked flight, owned by the App: the nav jumps and the stage
 * click/keyboard all drive this one controller.
 *
 * One click = one self-contained async sequence (`runPlan`), run
 * directly by the click handler — no driver effect, no animation
 * controls. The sequence awaits each phase before starting the
 * next, so every leg runs to completion and the next leg starts
 * from a clean state: fly in 3D (keyframed: live rest → far
 * z -600 / scale 1.5 / pitched 6° → peak z 0 / scale 1.5 /
 * level, ease-in) → wait for the incoming photo to decode →
 * dissolve it in over the outgoing one (280ms) while the reveal
 * starts → flip the base photo (the cut) → wait for the reveal
 * (z 0 → -150, scale 1.5 → 1, level, ease-out) → complete the
 * leg. Every photo was decoded at mount, so the decode wait is
 * normally ~0ms — it is only a safety net against a bitmap
 * evicted under memory pressure, so the stage never shows a black
 * frame. Each `animate()` is a fresh standalone call on the motion
 * values (the -VERSE pattern), starting from the LIVE pose
 * (`zMV.get()` / `scaleMV.get()` / `rxMV.get()`), with a SINGLE
 * ease — never a nested ease array — so a leg boundary can never
 * snap and a later leg cannot inherit a stale animation. A click
 * during a flight is ignored three ways: the handler guard
 * (`state.flight`), the reducer's `start` guard, and the
 * sequence's own running flag. Reduced motion jumps instantly
 * instead of flying.
 */
export function useFlight(): FlightController {
  const [state, dispatch] = useReducer(flightReducer, initialFlightState);
  const reduced = usePrefersReducedMotion();
  const scaleMV = useMotionValue(1);
  // The 3D pose, at rest: hovered a little back (REST_Z) and level.
  const zMV = useMotionValue(REST_Z);
  const rxMV = useMotionValue(0);
  const dissolveMV = useMotionValue(0);
  const runningRef = useRef(false);

  const flying = state.flight !== null;
  const incoming = state.flight ? state.flight.shots[state.flight.legIndex] : state.current;
  const legMs = state.flight ? LEG_MS : 0;

  // One click = one sequence. It runs the plan's legs in order,
  // awaiting each phase, and dispatches the state changes (start /
  // dissolve / cut / completeLeg) at the right moments. It is
  // guarded by `runningRef` (set synchronously, before the first
  // await) so a second click can never start a second sequence
  // while one is running — the handler guard and the reducer's
  // `start` guard back it up.
  const runPlan = useCallback(
    async (plan: FlightPlan) => {
      if (runningRef.current) return;
      runningRef.current = true;
      try {
        dispatch({ type: 'start', plan });
        for (let i = 0; i < plan.shots.length; i++) {
          const shot = plan.shots[i];
          const from = i === 0 ? plan.from : plan.shots[i - 1];
          const samePhoto = SCENES[shot].img === SCENES[from].img;
          if (samePhoto) {
            // Chapter → its room: the photo is already the right
            // one, so it only drifts a little further in — a touch
            // closer (z → DRIFT_Z) and a touch bigger (scale),
            // level. One animate() per value, same duration/ease.
            await Promise.all([
              animate(zMV, [zMV.get(), DRIFT_Z], {
                duration: LEG_MS / 1000,
                ease: DRIFT_EASE,
              }),
              animate(scaleMV, [scaleMV.get(), ZOOM_SAME_PHOTO], {
                duration: LEG_MS / 1000,
                ease: DRIFT_EASE,
              }),
              animate(rxMV, [rxMV.get(), 0], {
                duration: LEG_MS / 1000,
                ease: DRIFT_EASE,
              }),
            ]);
          } else {
            // Phase 1 — fly in to the peak, in 3D. ONE keyframed
            // animate() per value, same times and ease: it starts
            // at the LIVE pose (the rest — no jump), pulls back to
            // the far pose (z FAR_Z, scale FAR_SCALE, pitched down
            // FAR_RX — the wind-up, ~200ms), then dives to the
            // peak (z PEAK_Z, scale PEAK, level). The scale is
            // already PEAK at the far keyframe and does not change
            // during the dive, so the dive's growth comes purely
            // from the perspective (translateZ) — the camera moving
            // forward, not a 2D zoom.
            await Promise.all([
              animate(zMV, [zMV.get(), FAR_Z, PEAK_Z], {
                duration: (LEG_MS * CUT_AT) / 1000,
                times: [0, PULLBACK_AT, 1],
                ease: IN_EASE,
              }),
              animate(scaleMV, [scaleMV.get(), FAR_SCALE, PEAK], {
                duration: (LEG_MS * CUT_AT) / 1000,
                times: [0, PULLBACK_AT, 1],
                ease: IN_EASE,
              }),
              animate(rxMV, [rxMV.get(), FAR_RX, 0], {
                duration: (LEG_MS * CUT_AT) / 1000,
                times: [0, PULLBACK_AT, 1],
                ease: IN_EASE,
              }),
            ]);
            // Pass-through — decode-gated dissolve. The dissolve
            // never starts while the incoming photo is still
            // pending, so the stage never shows a black frame.
            await decodePhoto(asset(SCENES[shot].img));
            dissolveMV.set(0);
            dispatch({ type: 'dissolve', legIndex: i });
            // Phase 2 — reveal. It starts NOW, so it overlaps the
            // dissolve and the leg stays 1600ms: the room is
            // already opening up while the new shot fades in. The
            // camera pulls back slightly to its rest hover (z
            // PEAK_Z → REST_Z, scale PEAK → 1, level).
            const reveal = Promise.all([
              animate(zMV, [zMV.get(), REST_Z], {
                duration: (LEG_MS * (1 - CUT_AT)) / 1000,
                ease: OUT_EASE,
              }),
              animate(scaleMV, [scaleMV.get(), 1], {
                duration: (LEG_MS * (1 - CUT_AT)) / 1000,
                ease: OUT_EASE,
              }),
              animate(rxMV, [rxMV.get(), 0], {
                duration: (LEG_MS * (1 - CUT_AT)) / 1000,
                ease: OUT_EASE,
              }),
            ]);
            await animate(dissolveMV, 1, {
              duration: DISSOLVE_MS / 1000,
              ease: 'linear',
            });
            dispatch({ type: 'cut', legIndex: i });
            dissolveMV.set(0);
            await reveal;
          }
          dispatch({ type: 'completeLeg' });
        }
      } finally {
        runningRef.current = false;
      }
    },
    [scaleMV, zMV, rxMV, dissolveMV],
  );

  const jumpTo = useCallback(
    (target: number) => {
      dispatch({ type: 'jump', target });
      scaleMV.set(1);
      zMV.set(REST_Z);
      rxMV.set(0);
      dissolveMV.set(0);
    },
    [scaleMV, zMV, rxMV, dissolveMV],
  );

  const advance = useCallback(() => {
    if (reduced) {
      const next = nextStop(state.current);
      if (next !== null) jumpTo(next);
      return;
    }
    if (state.flight) return;
    const plan = planAdvance(state.current);
    if (plan === null) return;
    void runPlan(plan);
  }, [reduced, state, runPlan, jumpTo]);

  const back = useCallback(() => {
    if (reduced) {
      const prev = prevStop(state.current);
      if (prev !== null) jumpTo(prev);
      return;
    }
    if (state.flight) return;
    const prev = prevStop(state.current);
    if (prev === null) return;
    const plan = planDirect(state.current, prev);
    if (plan === null) return;
    void runPlan(plan);
  }, [reduced, state, runPlan, jumpTo]);

  const goToScene = useCallback(
    (id: string) => {
      const target = stopSceneForId(id);
      if (target === null || target === state.current) return;
      if (reduced) {
        jumpTo(target);
        return;
      }
      if (state.flight) return;
      const plan = planDirect(state.current, target);
      if (plan === null) return;
      void runPlan(plan);
    },
    [reduced, state, runPlan, jumpTo],
  );

  // Keyboard: Right / Down / Space / Enter steps in, Left / Up
  // steps back. Keys on a link, a button or the open menu belong to
  // that control, and the page is locked so nothing scrolls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function') {
        if (target.closest('a, button, input, textarea, select, [role="dialog"]')) return;
      }
      if (document.querySelector('.menu-overlay')) return;
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'Enter'
      ) {
        e.preventDefault();
        advance();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance, back]);

  return {
    current: state.current,
    incoming,
    outgoing: state.outgoing,
    flying,
    legMs,
    photo: state.photo,
    dissolve: state.dissolve,
    scaleMV,
    zMV,
    rxMV,
    dissolveMV,
    advance,
    back,
    goToScene,
  };
}
