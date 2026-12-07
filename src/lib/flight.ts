// Locked, click-driven camera flight — now a VIDEO flight.
//
// The SARAB site is a LOCKED page (no scroll): one fixed viewport.
// The user clicks (or presses a key) and the camera flies INTO the
// next room like a DRONE. The journey is a sequence of stops; the
// chapter lines ('Step inside.', 'Further in.') are pass-through
// beats shown during the flight into a room, not stops of their
// own. Nav links jump directly to a stop. A flight in progress
// ignores extra clicks, so rapid clicking cannot queue up broken
// states.
//
// WHY VIDEO: every transform-based version failed on the user's
// iPhone — 2D zoom, dissolve, light images, direct animate(),
// hallway removal, and a real 3D perspective flight all read as
// 'loạn xạ' / 'tệ hại' there, while rendering correctly on
// desktop. Moving a flat photo with a realtime transform
// (scale / translateZ / rotateX) asks the phone GPU to re-sample
// a large bitmap every frame, and on this iPhone that is exactly
// what stutters and jumps. A pre-rendered VIDEO is decoded by
// hardware (VideoToolbox) and composited as a stream — the motion
// is baked into the frames, so playback is smooth by construction.
// That is the whole point of this rewrite: no more realtime
// transform on a photo, ever. The flight IS a video.
//
// THE CLIPS: AI video generation is NOT available for this account
// in its country/region (the media tool returns a lasting 403), so
// the four leg clips are rendered locally with ffmpeg from the
// site's own photos — a slow Ken Burns push-in on the source photo,
// a 0.5s crossfade into the destination photo, and a settle back
// to rest on the destination. Each clip is exactly 3.0s, 1200×800,
// H.264 (see public/assets/leg*.mp4). They are real video files,
// not a transform, so they decode in hardware. The last frame of
// a clip IS the destination photo at rest zoom, so when the clip
// ends the destination still (already underneath) is revealed
// with no visible jump — the video and the still are the same
// image at the same framing.
//
// HOW A LEG RUNS (forward, the cinematic path): one click runs
// one self-contained async sequence, run directly by the click
// handler — no animation controls, no driver effect. The sequence
// dispatches `start` (the destination still flips in underneath
// and the clip mounts and plays on top), waits the clip's full
// VIDEO_MS (3000ms), then dispatches `land` and the clip
// unmounts, revealing the still. The video is an enhancement and
// the timer is the source of truth: if a clip is slow to buffer
// or fails, the flight still lands on time and the still is
// already there — never a black frame. Every clip is preloaded at
// mount (see Flight.tsx), so a click never waits on a download.
//
// BACK / NAV (a dissolve, not a video): the clips are forward-only
// — the clip into the pool starts at the tower, so playing it on
// a back flight from the living room would show the wrong room.
// Back and nav jumps therefore crossfade to the destination still
// over DISSOLVE_MS (400ms): functional, quick, and honest about
// what it is. The forward journey is where the video lives.
//
// The overlay (scrim + copy) dissolves with a no-dip crossfade —
// it is a tint and text, not a photo — so the text never dims the
// frame. There is no blur filter anywhere, so the flight stays
// crisp.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { SCENES, sceneById } from '../data/scenes';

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

/**
 * One leg's video clip: exactly 3000ms. Every leg clip is rendered
 * to this length (see public/assets/leg*.mp4), so the flight waits
 * exactly one clip per forward leg — no playbackRate tricks, no
 * partial playback, no cutting a clip short. The clip's last frame
 * is the destination photo at rest, so the still underneath is
 * revealed seamlessly when the clip ends.
 */
export const VIDEO_MS = 3000;

/**
 * A dissolve jump (back / nav): how long the crossfade to the
 * destination still runs. Quick and functional — the cinematic
 * video is reserved for the forward journey, where the clips
 * exist. It fits inside a single beat, so a back or nav jump
 * never feels like a flight that forgot its video.
 */
export const DISSOLVE_MS = 400;

/**
 * The video clip for a forward leg, keyed by "from-to" stop
 * indexes. One clip per forward segment of the journey — the
 * clips are forward-only, so back and nav jumps have no clip
 * (see planDirect) and dissolve instead.
 */
export const LEG_VIDEO: Record<string, string> = {
  '0-1': 'leg1-tower-pool.mp4',
  '1-3': 'leg2-pool-living.mp4',
  '3-5': 'leg3-living-suite.mp4',
  '5-6': 'leg4-suite-closing.mp4',
};

/** The clip for the forward leg from stop `from` to stop `to`,
    or null when there is no clip for that leg (back / nav). */
export function videoForLeg(from: number, to: number): string | null {
  return LEG_VIDEO[`${from}-${to}`] ?? null;
}

/** Every leg clip, in journey order — for the preload strip. */
export const LEG_VIDEOS: string[] = [...new Set(Object.values(LEG_VIDEO))];

/** The -VERSE flight ease: fast out, long soft settle. Kept for
    the reserve panel and copy. */
export const FLIGHT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/**
 * The chapter line ('Step inside.', 'Further in.') fades in this
 * far into its leg (fraction 0–1). It starts AFTER the video's
 * crossfade (which runs 1.5–2.0s of the 3.0s clip), so the line
 * appears as the destination room is revealed — never at the
 * start of the clip, and never competing with the room change.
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
 * photo or the video). A no-dip crossfade: the incoming overlay
 * is fully opaque before the outgoing leaves, so the frame never
 * dims. The video and the photo are always fully opaque
 * underneath, so the overlay is the only thing that fades.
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
 * (This is about the overlay — scrim + copy — only. The video and
 * the photo are always fully opaque, so their coverage is 1 by
 * construction.)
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
  /** The video clip for this flight (file under public/assets/),
      or null for a dissolve jump (back / nav) — the clips are
      forward-only, so a back or nav jump has no clip and
      crossfades to the destination still instead. */
  video: string | null;
  /** The chapter scene shown during the flight, or null when the
      flight goes straight into its room. */
  chapter: number | null;
  /** The stop the flight lands on. */
  destination: number;
  /** The stop the flight leaves from (== current at plan time). */
  from: number;
}

/**
 * The plan for stepping forward from `current` to the next stop
 * (the click / Right key): the leg's video clip, plus the chapter
 * beat when the destination has one ('Step inside.' before the
 * living room, 'Further in.' before the suite). Null at the end
 * (reserve).
 */
export function planAdvance(current: number): FlightPlan | null {
  const next = nextStop(current);
  if (next === null) return null;
  const chapter = chapterBefore(next);
  return { video: videoForLeg(current, next), chapter, destination: next, from: current };
}

/**
 * The plan for flying directly to `target` (back, or a nav jump):
 * a dissolve, no video — the clips are forward-only, so playing
 * one here would show the wrong room. Null when the target is not
 * a stop, or is the room you are already in.
 */
export function planDirect(current: number, target: number): FlightPlan | null {
  if (!isStop(target) || target === current) return null;
  return { video: null, chapter: null, destination: target, from: current };
}

export interface FlightState {
  /** The stop the user is standing in (a scene index). */
  current: number;
  /** The flight in progress, or null when standing still. */
  flight: FlightPlan | null;
  /** The shot fading out during a flight, or null. */
  outgoing: number | null;
  /** The scene whose photo the base photo element shows. It flips
      to the destination the moment a flight starts, so the
      destination still is already underneath the video while the
      clip plays — when the clip ends and unmounts, the still is
      revealed with no jump, because the clip's last frame IS this
      photo at rest. When a flight lands it is the destination
      room. */
  photo: number;
}

export const initialFlightState: FlightState = {
  current: 0,
  flight: null,
  outgoing: null,
  photo: 0,
};

export type FlightAction =
  | { type: 'start'; plan: FlightPlan }
  | { type: 'land' }
  | { type: 'jump'; target: number };

/**
 * Pure state machine for the locked flight. The flight sequence
 * (see `useFlight`) is the only thing that dispatches `start` /
 * `land`, in order — so the `start` guard (ignore while flying)
 * is belt and braces against a second sequence ever starting
 * mid-flight.
 */
export function flightReducer(state: FlightState, action: FlightAction): FlightState {
  switch (action.type) {
    case 'start': {
      if (state.flight) return state;
      return {
        ...state,
        flight: action.plan,
        outgoing: state.current,
        // The destination still flips in underneath the video NOW,
        // so it is already there when the clip ends.
        photo: action.plan.destination,
      };
    }
    case 'land': {
      const flight = state.flight;
      if (!flight) return state;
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
      return {
        current: action.target,
        flight: null,
        outgoing: null,
        photo: action.target,
      };
    }
  }
}

export interface FlightController {
  /** The stop the user is standing in (a scene index). */
  current: number;
  /** The shot currently on screen: the chapter during a video
      flight (so 'Step inside.' / 'Further in.' shows while the
      clip plays), else the destination; == current when standing
      still. */
  incoming: number;
  /** The shot fading out during a flight, or null. */
  outgoing: number | null;
  flying: boolean;
  /** Duration of the leg in progress, ms (0 when standing still):
      VIDEO_MS for a video flight, DISSOLVE_MS for a dissolve jump.
      The overlay fades over this duration. */
  legMs: number;
  /** The scene whose photo the base photo element shows — the
      destination still, flipped in at flight start. */
  photo: number;
  /** The video clip playing during a flight, or null (dissolve
      jump, or standing still). */
  video: string | null;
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

/** Awaitable timer — the flight's clock. The video plays in
    parallel; the timer is the source of truth for landing, so a
    slow clip can never hold the flight open, and in jsdom (where
    no video plays) the flight still completes. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The locked flight, owned by the App: the nav jumps and the stage
 * click/keyboard all drive this one controller.
 *
 * One click = one self-contained async sequence (`runPlan`), run
 * directly by the click handler — no driver effect, no animation
 * controls, no realtime transform on a photo. The sequence
 * dispatches `start` (the destination still flips in underneath
 * and the leg's clip mounts and plays on top), waits the leg's
 * duration (VIDEO_MS for a video flight, DISSOLVE_MS for a
 * dissolve jump), then dispatches `land` and the clip unmounts,
 * revealing the still. Each sequence is guarded by `runningRef`
 * (set synchronously, before the first await) so a second click
 * can never start a second sequence while one is running — the
 * handler guard and the reducer's `start` guard back it up.
 * Reduced motion jumps instantly instead of flying.
 */
export function useFlight(): FlightController {
  const [state, dispatch] = useReducer(flightReducer, initialFlightState);
  const reduced = usePrefersReducedMotion();
  const runningRef = useRef(false);

  const flying = state.flight !== null;
  const incoming = state.flight
    ? (state.flight.chapter ?? state.flight.destination)
    : state.current;
  const video = state.flight?.video ?? null;
  const legMs = state.flight ? (state.flight.video ? VIDEO_MS : DISSOLVE_MS) : 0;

  // One click = one sequence. It dispatches `start`, waits the
  // leg, then dispatches `land`. Guarded by `runningRef` (set
  // synchronously, before the first await) so a second click can
  // never start a second sequence while one is running.
  const runPlan = useCallback(async (plan: FlightPlan) => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      dispatch({ type: 'start', plan });
      await sleep(plan.video ? VIDEO_MS : DISSOLVE_MS);
      dispatch({ type: 'land' });
    } finally {
      runningRef.current = false;
    }
  }, []);

  const jumpTo = useCallback((target: number) => {
    dispatch({ type: 'jump', target });
  }, []);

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
    video,
    advance,
    back,
    goToScene,
  };
}
