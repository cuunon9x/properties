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
// Smoothness: the flight is a TIMED Motion animation (never
// scroll-linked). The hand-off is a DRONE fly-in, pass through,
// reveal — no opacity crossfade between photos, and no hard cut
// that reads as a jump:
//   - FLY IN (first half): the current photo zooms in DEEP
//     (scale 1 → ~2.2), as if the drone is flying toward and into
//     the building. A shallow zoom (1.25) reads as a slideshow;
//     a deep zoom reads as a drone.
//   - PASS THROUGH (at the peak, the midpoint): the photo swaps
//     to the next room through a SHORT dissolve (~280ms): the
//     incoming room fades in over the outgoing room while both
//     keep zooming. At deep zoom on desktop (2.2x) the image is
//     abstract detail, so the dissolve is barely noticeable —
//     the swap still reads as passing through the glass/wall.
//     On a phone the peak is only 1.5x, so the image is still
//     recognisable at the peak and a hard src flip reads as a
//     visible cut — the user reported 'vẫn loạn' on their iPhone
//     even after the gentler zoom (1.5x) and slower legs (2000ms)
//     on the fresh ?v=3 link, so the swap itself was the problem,
//     not the zoom. The dissolve is what makes the content change
//     smooth there. It is short on purpose: a long crossfade (the
//     old approach) lingered as a muddy double-exposure; 280ms
//     is a smooth morph, not a blend. Outside the dissolve window
//     there is only one photo, so no double-exposure can linger.
//   - REVEAL (second half): the next room's photo starts at the
//     same deep zoom and zooms OUT to scale 1, revealing the full
//     room — as if the drone has entered and the camera settles
//     to show the whole living room / suite.
//   - The zoom runs continuously through the whole flight and
//     across leg boundaries: the photo element is keyed by the
//     leg's shot, so it remounts (fresh, scale 1) at every leg
//     boundary, and the scale keyframes are memoised on the leg —
//     never on the photo — so the re-render that flips the source
//     at the peak cannot restart the zoom.
//   - Back flights are the reverse: a shallower pass-through
//     (the drone ducks back through the doorway it entered) and
//     a gentle settle on the previous room.
// The overlay (scrim + copy) still dissolves — it is a tint and
// text, not a photo — with a no-dip crossfade, so the text never
// dims the frame. There is no blur filter anywhere, so the flight
// stays crisp.
//
// On a phone (max-width: 900px) the flight is gentler: a
// shallower peak (1.5x forward, 1.3x back) and slower legs
// (2000ms). On a portrait phone the landscape photo is cropped
// to a narrow vertical slice, so a deep zoom is both more intense
// and heavier on the GPU — dropped frames that read as chaos on
// the user's iPhone. Desktop keeps the deep 2.2x / 1.6x peaks and
// the 1800ms / 1600ms legs. See FLIGHT_MS_MOBILE,
// CHAPTER_MS_MOBILE, DRONE_PEAK_MOBILE, DRONE_PEAK_BACK_MOBILE.

import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { SCENES, sceneById } from '../data/scenes';
import { asset } from './assets';

/** Promise-based setTimeout, for the async leg driver. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/**
 * Decode the photo at `url` (a full asset URL, as the <img> src).
 * Resolves when the bitmap is ready. Never rejects: a failed decode
 * (or a browser without decode(), like jsdom) resolves immediately,
 * so awaiting it can never hang the flight — the caller proceeds
 * and the browser decodes on demand. Each call is independent (a
 * fresh Image), so a test can stub decode() freely.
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

/** One timed drone flight into a room. Slightly longer than the
    old 1600ms, for a cinematic drone feel. */
export const FLIGHT_MS = 1800;
/**
 * A chapter beat ('Step inside.', 'Further in.') is a
 * pass-through leg, not a room — but it is NOT short. It used to
 * be 1000ms, which squeezed the deep zoom (1 → 2.2) and the
 * reveal (2.2 → 1) into 500ms halves: a rapid flick that read as
 * chaos ('loạn xạ lúc vào step') on the user's phone, and the
 * cloud verification could never catch a frame above 1.5x on the
 * pool → living chapter leg. At 1600ms the fly-in and the reveal
 * each have 800ms, so the drone move reads as slow and smooth.
 * It stays shorter than a room leg (a chapter is a doorway, not
 * a destination).
 */
export const CHAPTER_MS = 1600;
/**
 * On a phone the legs are slower still: 2000ms for every leg.
 * On a portrait phone the 1920×1280 landscape photo is cropped
 * to a narrow vertical slice, so a deep zoom is both more intense
 * (the visible slice narrows fast) and heavier on the GPU (a large
 * bitmap scaled in real time), and the user still reported the
 * 'Step inside.' leg as chaotic ('vẫn loạn nguyên, chưa fix bất
 * kể gì') after the desktop chapter leg was fixed and verified.
 * A slower leg gives each frame more time and makes the whole
 * move read as unhurried, not as a flick. Desktop is unchanged.
 */
export const FLIGHT_MS_MOBILE = 2000;
export const CHAPTER_MS_MOBILE = 2000;

/** The -VERSE flight ease: fast out, long soft settle. Kept for
    the reserve panel and copy; the PHOTO uses the drone eases. */
export const FLIGHT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/**
 * The drone fly-in ease: an accelerating ease-in, so the camera
 * picks up speed as it approaches the building — a drone
 * accelerating toward its target, not a slideshow zoom.
 */
export const DRONE_IN_EASE: [number, number, number, number] = [0.42, 0, 1, 1];

/**
 * The drone reveal ease: a decelerating ease-out (the -VERSE
 * ease), so the drone slows as it arrives and the room is
 * revealed gently.
 */
export const DRONE_OUT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];

/**
 * The chapter reveal ease: a gentle symmetric ease-in-out for
 * the zoom-out on a chapter leg ('Step inside.', 'Further in.').
 * The room-leg reveal ease above is a strong ease-out that
 * collapses most of the zoom-out into the first ~150ms after the
 * cut — on a phone the room snaps nearly to full frame, which
 * reads as a cut even when the zoom ran. The chapter reveal
 * spreads the zoom-out evenly over the whole reveal, so the room
 * opens over ~400ms and reads as a slow drone settle, not a snap.
 */
export const CHAPTER_OUT_EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];

/**
 * The chapter line ('Step inside.', 'Further in.') fades in this
 * far into its leg (fraction 0–1). It must start AFTER the
 * pass-through (CUT_AT), so the text fade never competes with the
 * photo zoom and the swap for the frame budget at the same
 * instant — the photo animation has the frame to itself during
 * the fly-in and the swap, and the line appears during the
 * reveal, not at the cut. (The old 0.55 started 50ms after the
 * swap on a 1000ms leg — essentially at the same instant — which
 * read as chaos on a phone.)
 */
export const CHAPTER_COPY_AT = 0.65;

/**
 * The same-photo drift ease: a gentle symmetric ease-in-out for
 * a leg that shows the same photo (chapter → its room), where
 * the photo only drifts a little further in.
 */
export const DRONE_DRIFT_EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];

/**
 * The drone's deep-zoom peak: how far the camera flies into the
 * building before passing through. A shallow zoom (1.25) reads
 * as a slideshow; ~2.2 reads as a drone. At the peak the image
 * is abstract detail, which masks the swap — and the softness
 * there is a help, not a flaw.
 */
export const DRONE_PEAK_DESKTOP = 2.2;
/**
 * Much shallower on a phone: 1.5x. On a portrait phone the
 * landscape photo is cropped to a narrow vertical slice, so a
 * 2.0x zoom both narrows the visible slice to a sliver (the room
 * reads as an unrecognisable smear at the peak) and costs the
 * GPU far more per frame (a large bitmap scaled in real time) —
 * dropped frames that read as chaos ('loạn') on the user's
 * iPhone. At 1.5x the peak stays recognisable detail and the
 * per-frame cost stays low, so the flight stays smooth.
 */
export const DRONE_PEAK_MOBILE = 1.5;
/** Back flights are a shallower pass-through: the drone ducks
    back through the doorway it entered, rather than plunging
    deep again. */
export const DRONE_PEAK_BACK = 1.6;
/** Shallower still on a phone, for the same reason as the
    forward mobile peak: 1.3x. */
export const DRONE_PEAK_BACK_MOBILE = 1.3;

/**
 * The pass-through point: the fraction of the leg at which the
 * photo is at its deep-zoom peak and swaps to the next room.
 * The scale keyframes put their peak here too, so the swap and
 * the peak coincide — the content change happens exactly when
 * the image is most abstract.
 */
export const CUT_AT = 0.5;

/**
 * The pass-through dissolve: how long the incoming photo fades in
 * over the outgoing photo at the deep-zoom peak. ~280ms — long
 * enough to read as a smooth content change (not a cut) and short
 * enough that it never lingers as a muddy double-exposure (the
 * long crossfade that flickered before). It must fit inside the
 * second half of the shortest leg (the desktop chapter leg:
 * 1600ms * (1 - CUT_AT) = 800ms), with the reveal still to run
 * after it. The dissolve is gated on the incoming photo being
 * decoded (see the leg driver), so it never starts on a photo
 * that is not ready — no black or empty frame.
 */
export const DISSOLVE_MS = 280;

/** Same-photo leg (chapter → its room): the photo is already
    there, so it only drifts a little further in instead of
    flying in deep. */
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
 * Overlay hand-off (the OVERLAY only — scrim + copy — not the
 * photo). A no-dip crossfade: the incoming overlay is fully
 * opaque before the outgoing leaves, so the frame never dims.
 * The PHOTO has its own short dissolve at the pass-through (see
 * DISSOLVE_MS): the incoming photo fades in over the outgoing
 * one for ~280ms, then the base flips and the dissolve layer
 * unmounts. Outside that window there is a single photo, so no
 * double-exposure can linger.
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
 * flies in deep (1 → peak), passes through at the peak, and
 * reveals by zooming out (peak → 1); the swap happens at
 * CUT_AT, exactly where the scale peaks. A same-photo leg
 * (chapter → its room) only drifts — the photo is already the
 * right one, so there is no fly-in and no swap. A chapter leg
 * ('Step inside.', 'Further in.') reveals with the gentle
 * CHAPTER_OUT_EASE instead of the strong DRONE_OUT_EASE, so the
 * room opens gradually over the whole reveal instead of snapping
 * to full frame in the first ~150ms after the cut.
 */
export function droneScaleKeyframes(
  direction: 'forward' | 'back',
  samePhoto: boolean,
  mobile: boolean,
  chapter = false,
): DroneScale {
  if (samePhoto) {
    return { values: [1, ZOOM_SAME_PHOTO], times: [0, 1], eases: [DRONE_DRIFT_EASE] };
  }
  const peak =
    direction === 'back'
      ? mobile
        ? DRONE_PEAK_BACK_MOBILE
        : DRONE_PEAK_BACK
      : mobile
        ? DRONE_PEAK_MOBILE
        : DRONE_PEAK_DESKTOP;
  return {
    values: [1, peak, 1],
    times: [0, CUT_AT, 1],
    eases: [DRONE_IN_EASE, chapter ? CHAPTER_OUT_EASE : DRONE_OUT_EASE],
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

/** How long one leg of a flight into `sceneIndex` lasts. On a
    phone every leg is slower (FLIGHT_MS_MOBILE / CHAPTER_MS_MOBILE):
    the deep zoom on a narrow portrait crop is heavier on the GPU,
    so a slower leg keeps the flight smooth. Desktop is unchanged. */
export function legMsFor(sceneIndex: number, mobile = false): number {
  if (isChapterScene(sceneIndex)) {
    return mobile ? CHAPTER_MS_MOBILE : CHAPTER_MS;
  }
  return mobile ? FLIGHT_MS_MOBILE : FLIGHT_MS;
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
  /** The scene whose photo the base photo element shows. It is
      the room the user is standing in (or leaving, during a
      flight). At the pass-through — the deep-zoom peak, the
      midpoint of the leg — the incoming shot first dissolves in
      over it (see `dissolve`); when the dissolve completes the
      base flips to the incoming shot, so the element shows the
      next room as it zooms out to reveal it. When a leg
      completes it is the shot that leg revealed. */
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
        // The leg just revealed its shot: the base already
        // flipped to it at the cut (after the dissolve), so the
        // next leg starts from it. Any dissolve is over by now;
        // clear it so the next leg starts with a single photo.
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
      fly in deep, pass through at the peak, reveal by zooming
      out (or a gentle drift on a same-photo leg). Memoised on
      the leg — never on the photo — so the re-render that flips
      the source at the peak cannot restart the zoom. */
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
 * click/keyboard all drive this one controller. One leg = one async
 * driver (see below): wait for the midpoint, wait for the incoming
 * photo to be decoded, dissolve the incoming shot in over the
 * outgoing one, flip the base photo, wait for the reveal, then
 * complete the leg. The Motion scale animation runs on the same
 * durations, so they stay in step. Reduced motion jumps instantly
 * instead of flying.
 */
export function useFlight(): FlightController {
  const [state, dispatch] = useReducer(flightReducer, initialFlightState);
  const reduced = usePrefersReducedMotion();
  const mobile = useIsMobile();

  const flying = state.flight !== null;
  const incoming = state.flight ? state.flight.shots[state.flight.legIndex] : state.current;
  const direction = state.flight?.direction ?? 'forward';
  /** On a phone the leg is slower (see legMsFor): the deep zoom
      on a narrow portrait crop is heavier on the GPU, so a slower
      leg keeps the flight smooth. Desktop is unchanged. */
  const legMs = state.flight ? legMsFor(incoming, mobile) : 0;
  /** Whether this leg shows the same photo as the one being left
      (chapter → its room). Stable for the whole leg: it depends
      on `incoming` and `outgoing`, never on `photo` (which flips
      at the pass-through). */
  const samePhoto =
    flying && state.outgoing !== null && SCENES[incoming].img === SCENES[state.outgoing].img;
  /** The drone's scale keyframes for this leg. Memoised on the
      leg — never on the photo — so the re-render that flips the
      source at the peak cannot restart the zoom. A chapter leg
      reveals with the gentle CHAPTER_OUT_EASE (see
      droneScaleKeyframes), so `incoming` is a dependency: the
      keyframes change when the leg changes from a chapter to a
      room even when direction/samePhoto do not. */
  const scaleKeyframes = useMemo(
    () => droneScaleKeyframes(direction, samePhoto, mobile, isChapterScene(incoming)),
    [direction, samePhoto, mobile, incoming],
  );

  // The leg driver: one async sequence per leg — wait for the
  // midpoint (the pass-through), wait for the incoming photo to be
  // decoded, start the dissolve, wait for it to finish, flip the
  // base photo (the cut), wait for the rest of the reveal, then
  // complete the leg. The dissolve is GATED on the decode: it
  // never starts while the incoming photo is still pending, so the
  // stage never shows a black frame. (The old code flipped the
  // source on a bare timer at the midpoint, and the pre-decode at
  // leg start was fire-and-forget — on the user's laptop the
  // living-room photo was still loading at the swap, so the whole
  // stage went black for a moment.) The leg extends by however
  // long the decode takes past the midpoint — normally ~0ms,
  // because the photo was decoded at mount — so the reveal always
  // starts after the dissolve, and the leg always completes after
  // the reveal. The dissolve, the cut and the leg completion are
  // in one sequence, so the cut can never fire after the leg
  // already completed (which would leave the photo wrong).
  useEffect(() => {
    if (!state.flight) return;
    let cancelled = false;
    const legIndex = state.flight.legIndex;
    const ms = legMs;
    const shot = incoming;
    // Start decoding the incoming photo at leg start. (It was
    // already decoded at mount; this is a cheap re-decode that
    // covers a bitmap evicted under memory pressure.)
    const decoded = decodePhoto(asset(SCENES[shot].img));
    const run = async () => {
      await sleep(ms * CUT_AT);
      if (cancelled) return;
      await decoded;
      if (cancelled) return;
      dispatch({ type: 'dissolve', legIndex });
      await sleep(DISSOLVE_MS);
      if (cancelled) return;
      dispatch({ type: 'cut', legIndex });
      await sleep(Math.max(0, ms * (1 - CUT_AT) - DISSOLVE_MS));
      if (cancelled) return;
      dispatch({ type: 'completeLeg' });
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [state.flight, legMs, incoming]);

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
