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
// scroll-linked). The outgoing photo pushes in and only fades out
// late in its leg, while the incoming photo settles in from a
// slight zoom and fades in late — the overlap is a brief ~300ms
// hand-off, never a long muddy 50/50 dissolve, and there is no
// blur filter anywhere, so the flight stays crisp.

import { useCallback, useEffect, useReducer, useState } from 'react';
import { SCENES, sceneById } from '../data/scenes';

/** One timed camera flight into a room (the -VERSE reference). */
export const FLIGHT_MS = 1400;
/** A chapter beat is shorter — it is a doorway, not a room. */
export const CHAPTER_MS = 1000;

/** The -VERSE flight ease: fast out, long soft settle. */
export const FLIGHT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/** Incoming photo start scale, forward flight (different photo). */
export const ZOOM_IN_DESKTOP = 1.12;
export const ZOOM_IN_MOBILE = 1.08;
/** Outgoing photo end scale, forward flight. */
export const ZOOM_OUT_DESKTOP = 1.14;
export const ZOOM_OUT_MOBILE = 1.1;
/** Back flight: the camera pulls out instead of pushing in. */
export const ZOOM_BACK_IN = 0.9;
export const ZOOM_BACK_OUT = 0.92;
/** Same-photo leg (chapter → its room): the photo is already
    there, so it only drifts a little further in instead of
    restarting the zoom. */
export const ZOOM_SAME_PHOTO = 1.06;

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
}

export const initialFlightState: FlightState = {
  current: 0,
  flight: null,
  outgoing: null,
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
        current: state.current,
        flight: { shots, legIndex: 0, direction: 'forward', destination: next },
        outgoing: state.current,
      };
    }
    case 'back': {
      if (state.flight) return state;
      const prev = prevStop(state.current);
      if (prev === null) return state;
      return {
        current: state.current,
        flight: { shots: [prev], legIndex: 0, direction: 'back', destination: prev },
        outgoing: state.current,
      };
    }
    case 'goTo': {
      if (state.flight) return state;
      const target = action.target;
      if (!isStop(target) || target === state.current) return state;
      return {
        current: state.current,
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
      return { current: flight.destination, flight: null, outgoing: null };
    }
    case 'jump': {
      if (!isStop(action.target)) return state;
      return { current: action.target, flight: null, outgoing: null };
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
  /** Incoming photo start scale (forward, different photo). */
  zoomIn: number;
  /** Outgoing photo end scale (forward). */
  zoomOut: number;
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
  const zoomIn = mobile ? ZOOM_IN_MOBILE : ZOOM_IN_DESKTOP;
  const zoomOut = mobile ? ZOOM_OUT_MOBILE : ZOOM_OUT_DESKTOP;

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
    zoomIn,
    zoomOut,
    advance,
    back,
    goToScene,
  };
}
