// Locked, click-driven camera flight — state machine + navigation.
//
// The SARAB site is a LOCKED page (no scroll): one fixed viewport.
// The user clicks (or presses a key) and the camera flies INTO the
// next room over ~1.6s. The journey is a sequence of stops; the
// chapter lines ('Step inside.', 'Further in.') are doorway beats
// inside the flight into a room, not stops of their own. Nav links
// jump directly to a stop. A flight in progress ignores extra
// clicks, so rapid clicking cannot queue up broken states.
//
// Smoothness: the flight is a TIMED Motion animation (never
// scroll-linked). The hand-off is a DOORWAY REVEAL — no opacity
// crossfade between photos, and no hard cut:
//   - The NEXT room's photo starts SMALL and CENTRED (a distant
//     doorway) and scales up smoothly to fill the screen.
//   - The CURRENT photo zooms in behind it (scale 1 → ~1.25), so
//     the whole frame is in continuous motion — no stop-start.
//   - BOTH photos are fully opaque at all times (opacity 1, never
//     semi-transparent). The GPU simply draws the opaque next
//     photo growing over the current one, so there is no alpha
//     blending and no muddy double-exposure — the flicker and the
//     double-exposure are impossible by construction.
//   - At the end of the leg the next photo is full-screen and the
//     current photo is fully covered; the next photo then becomes
//     the current photo for the following leg.
//   - A gentle ease-in-out (not the strong ease-out, which can
//     feel jumpy) and a slightly longer flight (~1.6s) keep the
//     reveal unhurried, like a camera dollying forward through a
//     doorway into the next room.
// The overlay (scrim + copy) still dissolves — it is a tint and
// text, not a photo — with a no-dip crossfade, so the text never
// dims the frame. There is no blur filter anywhere, so the flight
// stays crisp.

import { useCallback, useEffect, useReducer, useState } from 'react';
import { SCENES, sceneById } from '../data/scenes';

/** One timed camera flight into a room (the -VERSE reference). */
export const FLIGHT_MS = 1600;
/** A chapter beat is shorter — it is a doorway, not a room. */
export const CHAPTER_MS = 1000;

/** The -VERSE flight ease: fast out, long soft settle. Kept for
    the reserve panel and copy; the PHOTO uses REVEAL_EASE. */
export const FLIGHT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/**
 * The doorway reveal ease: a gentle, symmetric ease-in-out, so the
 * camera accelerates into the doorway and decelerates as the next
 * room fills the screen — an unhurried dolly, not a jumpy push.
 */
export const REVEAL_EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];

/** The reveal photo's starting scale: small and centred, like a
    distant doorway. It grows to 1 (full-screen) over the leg. */
export const REVEAL_START = 0.3;

/** The reveal photo's scale keyframes: a small centred doorway
    growing to full-screen. The end scale is 1, so by the end of
    the leg the reveal covers the current photo completely. */
export const REVEAL_SCALE: { values: number[]; times: number[] } = {
  values: [REVEAL_START, 1],
  times: [0, 1],
};

/**
 * Overlay hand-off (the OVERLAY only — scrim + copy — not the
 * photo). A no-dip crossfade: the incoming overlay is fully
 * opaque before the outgoing leaves, so the frame never dims.
 * The PHOTO never uses opacity: the next photo grows over the
 * current one at full opacity (see the doorway reveal above), so
 * two photos can never blend into a double-exposure.
 */
export const OPACITY_INCOMING: { values: number[]; times: number[] } = {
  values: [0, 0, 1],
  times: [0, 0.25, 0.6],
};
export const OPACITY_OUTGOING: { values: number[]; times: number[] } = {
  values: [1, 1, 0],
  times: [0, 0.6, 0.9],
};

/** Zoom peak for the current photo as the next room grows over it
    (the push-in that keeps the whole frame in motion). */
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
 * (This is about the overlay — scrim + copy — only. The photos
 * are always fully opaque, so their coverage is 1 by construction.)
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
  /** The scene whose photo the base photo element shows. It is the
      room the user is standing in (or leaving, during a flight).
      When a leg completes, it becomes the shot that leg revealed —
      the reveal photo is full-screen by then, so the base takes
      over its image and the reveal hides. There is no midpoint
      swap: the reveal grows over the base for the whole leg. */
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
        // The leg just revealed its shot: the reveal photo is
        // full-screen now, so the base takes over that shot's
        // image and the reveal hides for the next leg.
        return {
          ...state,
          flight: { ...flight, legIndex: flight.legIndex + 1 },
          outgoing: flight.shots[flight.legIndex],
          photo: flight.shots[flight.legIndex],
        };
      }
      // Landed: the base is the destination room.
      return {
        ...state,
        current: flight.destination,
        flight: null,
        outgoing: null,
        photo: flight.destination,
      };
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
      forward, a gentle one back. The base photo zooms to this
      peak while the next room grows over it. */
  zoomCut: number;
  /** The scene whose photo the base photo element shows. It
      becomes the revealed shot when a leg completes. */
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
