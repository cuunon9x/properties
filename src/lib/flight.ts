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
// This is a FROM-SCRATCH rewrite (2026-12-07). The old flight
// accumulated fixes — mobile/desktop branches, chapter-specific
// timings, a gentler mobile peak, a dissolve bolted on — and the
// user still reported 'loạn y nguyên' on their iPhone on every
// version. Two root causes remained, so the rewrite fixes both:
//   1. The photos were too heavy for a phone GPU: 1920×1280,
//      ~500KB each. Scaling a bitmap that large in real time
//      drops frames on an iPhone, which reads as chaos no matter
//      how clean the code is. The photos are now 1200×800
//      (~80–125KB each) — plenty for a 390px phone and a 1920px
//      desktop, and far lighter per frame.
//   2. The room change (swap) was visible as a cut. The rewrite
//      makes the swap a short dissolve at the pass-through, built
//      into the design from the start — not a patch.
//
// One flight, one speed, one peak:
//   - Every leg lasts LEG_MS (1600ms). Rooms and chapters alike.
//   - Every photo-change leg flies in to PEAK (1.8x) and reveals
//     back to 1. At 1.8x the image is abstract detail at the peak,
//     so the pass-through reads as flying through the glass — and
//     with the lighter photos the per-frame GPU cost stays low.
//   - FLY IN (first half): scale 1 → 1.8, ease-in, so the camera
//     picks up speed as it approaches the building.
//   - PASS THROUGH (at the peak, the midpoint): the next room
//     DISSOLVES in over the current one (~280ms): a second photo
//     layer fades in while both keep zooming. The dissolve is
//     short on purpose — a long crossfade lingered as a muddy
//     double-exposure. Outside the dissolve window there is one
//     photo, so no double-exposure can linger. The dissolve is
//     gated on the incoming photo being decoded, so it never
//     starts on a photo that is not ready.
//   - REVEAL (second half): the next room zooms out 1.8 → 1,
//     ease-out, so the drone slows as it arrives and the room is
//     revealed gently.
//   - A same-photo leg (chapter → its room) only drifts a little
//     further in — the photo is already the right one.
// The zoom runs IMPERATIVELY (animation controls + a motion
// value), restarted explicitly at the start of every leg, each
// phase with a SINGLE ease — the pattern the -VERSE flights use,
// which provably renders in a real browser. (The zoom was once
// declarative keyframes on a remounting element with a nested
// ease array, and real Chrome's WAAPI path never applied it —
// the photo was never caught above 1.2x, so the swap was an
// unmasked hard cut.)
// The overlay (scrim + copy) dissolves with a no-dip crossfade —
// it is a tint and text, not a photo — so the text never dims the
// frame. There is no blur filter anywhere, so the flight stays
// crisp.

import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { SCENES, sceneById } from '../data/scenes';
import { asset } from './assets';

/** Promise-based setTimeout, for the leg driver. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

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
 * second half of the leg (1600ms * 0.5 = 800ms) with the reveal
 * still to run after it. Gated on the incoming photo being decoded,
 * so it never starts on a photo that is not ready — no black or
 * empty frame.
 */
export const DISSOLVE_MS = 280;

/**
 * The drone's peak: how far the camera flies in before passing
 * through. 1.8x — deep enough that the image is abstract detail
 * at the peak (the pass-through reads as flying through the
 * glass), light enough for a phone GPU now that the photos are
 * 1200×800. One peak for every screen and every direction: no
 * mobile/desktop branching, no shallower back peak.
 */
export const PEAK = 1.8;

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

export type DroneEase = [number, number, number, number];

export interface DroneScale {
  /** Scale keyframes for the single photo element over one leg. */
  values: number[];
  /** Keyframe times (0–1), same length as values. */
  times: number[];
  /** One ease per segment (values.length - 1 entries). */
  eases: DroneEase[];
}

/**
 * The drone's scale keyframes for one leg. A photo-change leg
 * flies in (1 → 1.8), passes through at the peak, and reveals by
 * zooming out (1.8 → 1); the swap happens at CUT_AT, exactly
 * where the scale peaks. A same-photo leg (chapter → its room)
 * only drifts — the photo is already the right one, so there is
 * no fly-in and no swap. One peak, one duration, every leg.
 */
export function droneScaleKeyframes(samePhoto: boolean): DroneScale {
  if (samePhoto) {
    return { values: [1, ZOOM_SAME_PHOTO], times: [0, 1], eases: [DRIFT_EASE] };
  }
  return {
    values: [1, PEAK, 1],
    times: [0, CUT_AT, 1],
    eases: [IN_EASE, OUT_EASE],
  };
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
  direction: 'forward' | 'back';
  destination: number;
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
  | { type: 'advance' }
  | { type: 'back' }
  | { type: 'goTo'; target: number }
  | { type: 'completeLeg' }
  | { type: 'dissolve'; legIndex: number }
  | { type: 'cut'; legIndex: number }
  | { type: 'jump'; target: number };

/**
 * Pure state machine for the locked flight. Any navigation action
 * while a flight is in progress is ignored, so a click (or key)
 * during a flight can never queue up broken states.
 */
export function flightReducer(state: FlightState, action: FlightAction): FlightState {
  switch (action.type) {
    case 'advance': {
      if (state.flight) return state;
      const next = nextStop(state.current);
      if (next === null) return state;
      const chapter = chapterBefore(next);
      const shots = chapter !== null ? [chapter, next] : [next];
      return {
        ...state,
        flight: { shots, legIndex: 0, direction: 'forward', destination: next },
        outgoing: state.current,
      };
    }
    case 'back': {
      if (state.flight) return state;
      const prev = prevStop(state.current);
      if (prev === null) return state;
      return {
        ...state,
        flight: { shots: [prev], legIndex: 0, direction: 'back', destination: prev },
        outgoing: state.current,
      };
    }
    case 'goTo': {
      if (state.flight) return state;
      const target = action.target;
      if (!isStop(target) || target === state.current) return state;
      return {
        ...state,
        flight: {
          shots: [target],
          legIndex: 0,
          direction: target > state.current ? 'forward' : 'back',
          destination: target,
        },
        outgoing: state.current,
      };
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
      // A stale dissolve timer firing after its leg already
      // finished must be a no-op — otherwise it would fade a
      // photo in mid-way through the next leg.
      if (!flight || flight.legIndex !== action.legIndex) return state;
      const shot = flight.shots[flight.legIndex];
      // A same-photo leg (chapter → its room) shows the same
      // image either way, so there is nothing to dissolve in.
      if (SCENES[shot].img === SCENES[state.photo].img) return state;
      return { ...state, dissolve: shot };
    }
    case 'cut': {
      const flight = state.flight;
      // A stale cut timer firing after its leg already finished
      // must be a no-op — otherwise it would flip the photo
      // mid-way through the next leg.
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
  direction: 'forward' | 'back';
  /** Duration of the leg in progress, ms (0 when standing still). */
  legMs: number;
  /** The drone's scale keyframes for the leg in progress:
      fly in, pass through at the peak, reveal by zooming out
      (or a gentle drift on a same-photo leg). */
  scaleKeyframes: DroneScale;
  /** The scene whose photo the base photo element shows. It
      flips to the incoming shot at the cut, after the dissolve. */
  photo: number;
  /** The shot dissolving in at the pass-through, or null when no
      dissolve is running. While set, the stage renders a second
      photo layer (this shot) fading in over the base photo. */
  dissolve: number | null;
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
 * click/keyboard all drive this one controller. One leg = one
 * driver: wait for the midpoint, wait for the incoming photo to be
 * decoded, dissolve the incoming shot in over the outgoing one,
 * flip the base photo, wait for the reveal, then complete the leg.
 * Every photo was decoded at mount, so the decode wait is normally
 * ~0ms — it is only a safety net against a bitmap evicted under
 * memory pressure, so the stage never shows a black frame. The
 * Motion scale animation runs on the same duration, so they stay
 * in step. Reduced motion jumps instantly instead of flying.
 */
export function useFlight(): FlightController {
  const [state, dispatch] = useReducer(flightReducer, initialFlightState);
  const reduced = usePrefersReducedMotion();

  const flying = state.flight !== null;
  const incoming = state.flight ? state.flight.shots[state.flight.legIndex] : state.current;
  const direction = state.flight?.direction ?? 'forward';
  const legMs = state.flight ? LEG_MS : 0;
  /** Whether this leg shows the same photo as the one being left
      (chapter → its room). Stable for the whole leg: it depends
      on `incoming` and `outgoing`, never on `photo` (which flips
      at the pass-through). */
  const samePhoto =
    flying && state.outgoing !== null && SCENES[incoming].img === SCENES[state.outgoing].img;
  /** The drone's scale keyframes for this leg. One peak, one
      duration, every leg — the only input is whether the leg
      changes the photo. */
  const scaleKeyframes = useMemo(() => droneScaleKeyframes(samePhoto), [samePhoto]);

  // The leg driver: wait for the midpoint (the pass-through), wait
  // for the incoming photo to be decoded, start the dissolve, wait
  // for it to finish, flip the base photo (the cut), wait for the
  // rest of the reveal, then complete the leg. The dissolve is
  // GATED on the decode: it never starts while the incoming photo
  // is still pending, so the stage never shows a black frame. The
  // dissolve, the cut and the leg completion are in one sequence,
  // so the cut can never fire after the leg already completed
  // (which would leave the photo wrong).
  useEffect(() => {
    if (!state.flight) return;
    let cancelled = false;
    const legIndex = state.flight.legIndex;
    const shot = incoming;
    const decoded = decodePhoto(asset(SCENES[shot].img));
    const run = async () => {
      await sleep(LEG_MS * CUT_AT);
      if (cancelled) return;
      await decoded;
      if (cancelled) return;
      dispatch({ type: 'dissolve', legIndex });
      await sleep(DISSOLVE_MS);
      if (cancelled) return;
      dispatch({ type: 'cut', legIndex });
      await sleep(Math.max(0, LEG_MS * (1 - CUT_AT) - DISSOLVE_MS));
      if (cancelled) return;
      dispatch({ type: 'completeLeg' });
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [state.flight, incoming]);

  const advance = useCallback(() => {
    if (reduced) {
      const next = nextStop(state.current);
      if (next !== null) dispatch({ type: 'jump', target: next });
      return;
    }
    dispatch({ type: 'advance' });
  }, [reduced, state]);

  const back = useCallback(() => {
    if (reduced) {
      const prev = prevStop(state.current);
      if (prev !== null) dispatch({ type: 'jump', target: prev });
      return;
    }
    dispatch({ type: 'back' });
  }, [reduced, state]);

  const goToScene = useCallback(
    (id: string) => {
      const target = stopSceneForId(id);
      if (target === null || target === state.current) return;
      if (reduced) {
        dispatch({ type: 'jump', target });
        return;
      }
      dispatch({ type: 'goTo', target });
    },
    [reduced, state],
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
    direction,
    legMs,
    scaleKeyframes,
    photo: state.photo,
    dissolve: state.dissolve,
    advance,
    back,
    goToScene,
  };
}
