// Locked, click-driven camera flight — state machine + navigation.
//
// The SARAB site is a LOCKED page (no scroll): one fixed viewport.
// The user clicks (or presses a key) and the camera flies INTO the
// next room over ~1.4s. The journey is a sequence of stops; the
// chapter lines ('Step inside.', 'Further in.') are doorway beats
// inside the flight into a room, not stops of their own. Nav links
// jump directly to a stop. A flight in progress ignores extra
// clicks, so rapid clicking cannot queue up broken states.
//
// Smoothness: the flight is a TIMED Motion animation (never
// scroll-linked). The hand-off is a ZOOM-CUT with a DISCRETE swap:
// a single photo element flies — it pushes in, and at the midpoint
// its image source flips to the next room (a state change, not an
// opacity fade), then it settles. There is only ever ONE photo
// element, so two photos can never overlap — the midpoint
// double-exposure is impossible by construction. The earlier ~14ms
// opacity swap still interpolated for ~14ms and screenshots caught
// the overlap, so the opacity swap is gone entirely for the photo.
// (The OPACITY_* keyframes below now drive only the overlay —
// scrim + copy — which is a tint and text, not a photo.) There is
// no blur filter anywhere, so the flight stays crisp.

import { useCallback, useEffect, useReducer, useState } from 'react';
import { SCENES, sceneById } from '../data/scenes';

/** One timed camera flight into a room (the -VERSE reference). */
export const FLIGHT_MS = 1400;
/** A chapter beat is shorter — it is a doorway, not a room. */
export const CHAPTER_MS = 1000;

/** The -VERSE flight ease: fast out, long soft settle. */
export const FLIGHT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/**
 * Overlay hand-off for a photo change (the OVERLAY only — scrim +
 * copy — not the photo). The overlay hard-cuts at the midpoint, in
 * step with the photo's discrete source swap: the outgoing overlay
 * is fully visible for the first half and gone at the cut; the
 * incoming overlay is hidden for the first half and appears at the
 * cut. The cut window is 1% of the leg (~14ms) — a cut, not a
 * dimming pulse. The PHOTO itself never uses opacity: there is a
 * single photo element whose source flips discretely at the cut
 * (see the `cut` action and `photo` in the state below), so two
 * photos can never overlap.
 */
/** The swap happens at the midpoint of the leg. */
export const CUT_AT = 0.5;
/** The swap window, as a fraction of the leg (~14ms at 1400ms). */
export const CUT_WINDOW = 0.01;
export const OPACITY_INCOMING: { values: number[]; times: number[] } = {
  values: [0, 0, 1],
  times: [0, CUT_AT, CUT_AT + CUT_WINDOW],
};
export const OPACITY_OUTGOING: { values: number[]; times: number[] } = {
  values: [1, 1, 0],
  times: [0, CUT_AT, CUT_AT + CUT_WINDOW],
};

/** Zoom-cut peak scale (the push-in that masks the swap). */
export const ZOOM_CUT_DESKTOP = 1.25;
export const ZOOM_CUT_MOBILE = 1.2;
/** Back-flight peak: gentle, the same as the old back zoom. Both
    scales stay at or above 1 — a photo that shrinks below 1 no
    longer covers the viewport and the dark stage shows at the edges,
    which reads as a flicker. */
export const ZOOM_CUT_BACK = 1.06;
/** Same-photo leg (chapter → its room): the photo is already
    there, so it only drifts a little further in instead of
    restarting the zoom. */
export const ZOOM_SAME_PHOTO = 1.06;

/**
 * Same-photo overlay hand-off (a chapter leg into its room): the
 * photo is identical, so only the overlay (scrim + copy) dissolves.
 * Keep the no-dip crossfade here (incoming fully opaque before the
 * outgoing leaves), because an instant swap would make the scrim
 * and the chapter line jump. The photo itself is a single element
 * showing the same image, so there is nothing to swap.
 */
export const OPACITY_INCOMING_SAME: { values: number[]; times: number[] } = {
  values: [0, 0, 1],
  times: [0, 0.25, 0.6],
};
export const OPACITY_OUTGOING_SAME: { values: number[]; times: number[] } = {
  values: [1, 1, 0],
  times: [0, 0.6, 0.9],
};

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
 * Combined overlay coverage for a pair of opacity keyframe sets at
 * leg progress `t`: the incoming layer (on top) plus whatever of
 * the outgoing shows through it. 1 means the overlay is fully
 * present; below 1 the stage shows through and the flight dims.
 * (This is about the overlay — scrim + copy — only. The photo is
 * a single element and is always fully opaque, so its coverage is
 * 1 by construction.)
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

/** How long one leg of a flight into `sceneIndex` lasts. */
export function legMsFor(sceneIndex: number): number {
  return isChapterScene(sceneIndex) ? CHAPTER_MS : FLIGHT_MS;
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
  /** The scene whose photo the single photo element shows. The cut
      flips it mid-leg; there is only ever one photo, so two photos
      can never both be visible. */
  photo: number;
}

export const initialFlightState: FlightState = {
  current: 0,
  flight: null,
  outgoing: null,
  photo: 0,
};

export type FlightAction =
  | { type: 'advance' }
  | { type: 'back' }
  | { type: 'goTo'; target: number }
  | { type: 'completeLeg' }
  /** The cut: halfway through a leg, the single photo's source
      flips to the incoming shot — a discrete state change, not an
      opacity fade. `legIndex` guards against a stale timer firing
      after the leg already finished. */
  | { type: 'cut'; legIndex: number }
  | { type: 'jump'; target: number };

/**
 * Pure state machine for the locked flight. Any navigation action
 * while a flight is in progress is ignored, so a click (or key)
 * during a flight can never queue a broken state.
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
        return {
          ...state,
          flight: { ...flight, legIndex: flight.legIndex + 1 },
          outgoing: flight.shots[flight.legIndex],
        };
      }
      // Landed: the photo is already the destination (the cut
      // flipped it mid-leg), so it is preserved by the spread.
      return { ...state, current: flight.destination, flight: null, outgoing: null };
    }
    case 'cut': {
      const flight = state.flight;
      // A stale cut (the leg already finished) must not move the
      // photo — the legIndex pins this cut to its own leg.
      if (!flight || flight.legIndex !== action.legIndex) return state;
      return { ...state, photo: flight.shots[flight.legIndex] };
    }
    case 'jump': {
      if (!isStop(action.target)) return state;
      return { current: action.target, flight: null, outgoing: null, photo: action.target };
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
  /** The push-in peak for the flight in progress: a strong push
      forward, a gentle one back. The zoom-cut masks the swap. */
  zoomCut: number;
  /** The scene whose photo the single photo element shows. It
      flips to the incoming shot at the cut, mid-leg. */
  photo: number;
  /** Fly into the next room (ignored while flying / at the end). */
  advance: () => void;
  /** Fly back to the previous room (ignored while flying / at the tower). */
  back: () => void;
  /** Fly directly to a nav stop (tower / living / suites / reserve). */
  goToScene: (id: string) => void;
}

/** True on a narrow (phone) viewport. */
export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 900px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return mobile;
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
 * click/keyboard all drive this one controller. One leg = one timer;
 * when the leg's time is up the flight moves to its next shot (or
 * lands). The timer is the clock — the Motion animation runs on the
 * same duration, so they stay in step. Reduced motion jumps
 * instantly instead of flying.
 */
export function useFlight(): FlightController {
  const [state, dispatch] = useReducer(flightReducer, initialFlightState);
  const reduced = usePrefersReducedMotion();
  const mobile = useIsMobile();

  const flying = state.flight !== null;
  const incoming = state.flight ? state.flight.shots[state.flight.legIndex] : state.current;
  const direction = state.flight?.direction ?? 'forward';
  const legMs = state.flight ? legMsFor(incoming) : 0;
  /** The push-in peak for this flight: a strong push forward, a
      gentle one back. */
  const zoomCut =
    direction === 'back' ? ZOOM_CUT_BACK : mobile ? ZOOM_CUT_MOBILE : ZOOM_CUT_DESKTOP;

  useEffect(() => {
    if (!state.flight) return;
    const t = window.setTimeout(() => dispatch({ type: 'completeLeg' }), legMs);
    return () => window.clearTimeout(t);
  }, [state.flight, legMs]);

  // The cut: halfway through the leg, the single photo's source
  // flips to the incoming room. It is a discrete state change (the
  // `cut` action), not an opacity fade, so there is no frame where
  // two photos are both visible. The timer is the clock, same as
  // the leg timer above. The legIndex pins the timer to its leg, so
  // a stale timer cannot move the photo after the leg finished.
  useEffect(() => {
    if (!state.flight) return;
    const legIndex = state.flight.legIndex;
    const t = window.setTimeout(
      () => dispatch({ type: 'cut', legIndex }),
      legMs * CUT_AT,
    );
    return () => window.clearTimeout(t);
  }, [state.flight, legMs]);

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
    zoomCut,
    photo: state.photo,
    advance,
    back,
    goToScene,
  };
}
