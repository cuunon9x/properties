// Pure-logic checks: the locked click-driven VIDEO flight state
// machine, scene journey integrity, nav targets, reserve details,
// and that every referenced photo and video exists — and is light.
// No DOM needed.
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
  DISSOLVE_MS,
  LEG_VIDEO,
  LEG_VIDEOS,
  OPACITY_INCOMING,
  OPACITY_OUTGOING,
  STOPS,
  VIDEO_MS,
  chapterBefore,
  coverageAt,
  flightReducer,
  initialFlightState,
  isStop,
  nextStop,
  planAdvance,
  planDirect,
  prevStop,
  stopSceneForId,
  videoForLeg,
  type FlightState,
} from '../src/lib/flight';

describe('flight state machine', () => {
  it('starts at the tower, standing still', () => {
    expect(initialFlightState.current).toBe(0);
    expect(initialFlightState.flight).toBeNull();
    expect(initialFlightState.outgoing).toBeNull();
    expect(initialFlightState.photo).toBe(0);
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

  it('advance from the tower flies the tower → pool clip, no chapter', () => {
    const plan = planAdvance(0)!;
    expect(plan.video).toBe('leg1-tower-pool.mp4');
    expect(plan.chapter).toBeNull();
    expect(plan.destination).toBe(1);
    expect(plan.from).toBe(0);
    const s = flightReducer(initialFlightState, { type: 'start', plan });
    expect(s.flight?.video).toBe('leg1-tower-pool.mp4');
    expect(s.outgoing).toBe(0);
    // The destination still flips in underneath the video NOW, so
    // it is already there when the clip ends.
    expect(s.photo).toBe(1);
  });

  it('advance from the pool plays the pool → living clip through the "Step inside." chapter', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const plan = planAdvance(1)!;
    expect(plan.video).toBe('leg2-pool-living.mp4');
    expect(plan.chapter).toBe(2);
    expect(plan.destination).toBe(3);
    expect(chapterBefore(3)).toBe(2);
    const s = flightReducer(atPool, { type: 'start', plan });
    expect(s.flight?.video).toBe('leg2-pool-living.mp4');
    expect(s.flight?.chapter).toBe(2);
    expect(s.photo).toBe(3);
  });

  it('advance from the living room plays the living → suite clip through the "Further in." chapter — the suite photo, not a hallway', () => {
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const plan = planAdvance(3)!;
    expect(plan.video).toBe('leg3-living-suite.mp4');
    expect(plan.chapter).toBe(4);
    expect(plan.destination).toBe(5);
    // The "Further in." pass-through shows the suite photo
    // directly (like 'step-inside' shares the living-room photo),
    // so the flight flies straight from the living room into the
    // suite — no dark hallway in between.
    expect(SCENES[4].img).toBe('master-suite.webp');
    expect(SCENES[4].img).toBe(SCENES[5].img);
    const s = flightReducer(atLiving, { type: 'start', plan });
    expect(s.flight?.video).toBe('leg3-living-suite.mp4');
    expect(s.photo).toBe(5);
  });

  it('advance from the suite plays the suite → closing clip', () => {
    const atSuites: FlightState = { current: 5, flight: null, outgoing: null, photo: 5 };
    const plan = planAdvance(5)!;
    expect(plan.video).toBe('leg4-suite-closing.mp4');
    expect(plan.chapter).toBeNull();
    expect(plan.destination).toBe(6);
    const s = flightReducer(atSuites, { type: 'start', plan });
    expect(s.flight?.video).toBe('leg4-suite-closing.mp4');
    expect(s.photo).toBe(6);
  });

  it('advance at the reserve panel does nothing', () => {
    expect(planAdvance(6)).toBeNull();
  });

  it('landing completes the flight on the destination', () => {
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const flying = flightReducer(atPool, { type: 'start', plan: planAdvance(1)! });
    expect(flying.current).toBe(1);
    expect(flying.flight).not.toBeNull();
    const landed = flightReducer(flying, { type: 'land' });
    expect(landed.current).toBe(3);
    expect(landed.flight).toBeNull();
    expect(landed.outgoing).toBeNull();
    expect(landed.photo).toBe(3);
    // Landing with no flight in progress is a no-op.
    expect(flightReducer(landed, { type: 'land' })).toBe(landed);
  });

  it('a click during a flight is ignored', () => {
    // The flight sequence is the only thing that dispatches
    // `start`, and it guards itself — but the reducer also refuses
    // a second `start` while a flight is in progress, so a rapid
    // second click can never start a second sequence.
    const atPool: FlightState = { current: 1, flight: null, outgoing: null, photo: 1 };
    const flying = flightReducer(atPool, { type: 'start', plan: planAdvance(1)! });
    expect(flightReducer(flying, { type: 'start', plan: planAdvance(1)! })).toBe(flying);
    expect(flightReducer(flying, { type: 'start', plan: planDirect(1, 3)! })).toBe(flying);
  });

  it('back and nav jumps are a dissolve, not a video — the clips are forward-only', () => {
    // The clip into the pool starts at the tower, so playing it
    // on a back flight from the living room would show the wrong
    // room. Back and nav jumps therefore crossfade to the
    // destination still instead of playing a clip.
    const atLiving: FlightState = { current: 3, flight: null, outgoing: null, photo: 3 };
    const plan = planDirect(3, 1)!;
    expect(plan.video).toBeNull();
    expect(plan.chapter).toBeNull();
    expect(plan.destination).toBe(1);
    expect(plan.from).toBe(3);
    const s = flightReducer(atLiving, { type: 'start', plan });
    expect(s.flight?.video).toBeNull();
    expect(s.photo).toBe(1);
    expect(planDirect(5, 3)!.video).toBeNull();
    const nav = planDirect(0, 5)!;
    expect(nav.video).toBeNull();
    expect(nav.destination).toBe(5);
  });

  it('back at the tower does nothing', () => {
    // There is no previous stop, and a direct plan to the room
    // you are in (or to a non-stop) is null.
    expect(prevStop(0)).toBeNull();
    expect(planDirect(0, 0)).toBeNull();
    expect(planDirect(0, 2)).toBeNull();
  });

  it('a nav jump to the room you are in does nothing', () => {
    expect(planDirect(3, 3)).toBeNull();
  });

  it('jump moves instantly (reduced motion)', () => {
    const s = flightReducer(initialFlightState, { type: 'jump', target: 5 });
    expect(s.current).toBe(5);
    expect(s.flight).toBeNull();
    expect(s.photo).toBe(5);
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

describe('video flight', () => {
  it('one clip per forward leg, exactly 3.0s — no playbackRate tricks, no partial playback', () => {
    // Every leg clip is rendered to exactly VIDEO_MS, so the
    // flight waits exactly one clip per forward leg. A leg is
    // 2–3s of motion, and the clip IS that motion — it is not a
    // 10s clip cut short or sped up.
    expect(VIDEO_MS).toBe(3000);
    expect(Object.keys(LEG_VIDEO).sort()).toEqual(['0-1', '1-3', '3-5', '5-6']);
    expect(LEG_VIDEOS).toEqual([
      'leg1-tower-pool.mp4',
      'leg2-pool-living.mp4',
      'leg3-living-suite.mp4',
      'leg4-suite-closing.mp4',
    ]);
  });

  it('the right clip for the right leg', () => {
    expect(videoForLeg(0, 1)).toBe('leg1-tower-pool.mp4');
    expect(videoForLeg(1, 3)).toBe('leg2-pool-living.mp4');
    expect(videoForLeg(3, 5)).toBe('leg3-living-suite.mp4');
    expect(videoForLeg(5, 6)).toBe('leg4-suite-closing.mp4');
    // Back and nav legs have no clip.
    expect(videoForLeg(1, 0)).toBeNull();
    expect(videoForLeg(3, 1)).toBeNull();
    expect(videoForLeg(0, 5)).toBeNull();
    expect(videoForLeg(0, 0)).toBeNull();
  });

  it('a dissolve jump is quick — the video is reserved for the forward journey', () => {
    // Back / nav crossfade in DISSOLVE_MS: quick and functional,
    // never a flight that forgot its video. It is much shorter
    // than a video leg, so a back or nav jump never feels like a
    // stalled flight.
    expect(DISSOLVE_MS).toBe(400);
    expect(DISSOLVE_MS).toBeLessThan(VIDEO_MS);
  });

  it('the chapter line comes in after the video crossfade', () => {
    // The chapter line ('Step inside.', 'Further in.') fades in
    // at CHAPTER_COPY_AT of the 3.0s clip — 1.95s, after the
    // clip's crossfade (1.5–2.0s) — so the line appears as the
    // destination room is revealed, never at the start of the
    // clip and never competing with the room change.
    expect(CHAPTER_COPY_AT).toBe(0.65);
    expect(CHAPTER_COPY_AT * VIDEO_MS).toBeGreaterThan(1500);
    expect(CHAPTER_COPY_AT * VIDEO_MS).toBeLessThan(VIDEO_MS);
  });

  it('there is no realtime transform on a photo anymore', () => {
    // The whole point of the video flight: no scale, no
    // translateZ, no rotateX, no perspective — the motion is
    // baked into the video frames. The CSS must not carry a
    // perspective, and the photo must sit exactly on the viewport
    // (inset 0), because a static photo needs no overscan.
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).not.toContain('perspective:');
    expect(css).not.toContain('photo-dissolve');
    expect(css).toContain('.flight-video');
    expect(css).toContain('object-fit: cover');
    // The photo is static (inset 0), not overscanned for a 3D pose.
    const photoBlock = /\.photo\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(photoBlock).toContain('inset: 0');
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
});

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');

/** True when the file is an MP4 (a 4-byte box size, then 'ftyp'). */
function isMp4(path: string): boolean {
  const buf = readFileSync(path);
  return buf.length > 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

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
    // The photos are 1200×800 (~80–125KB): scaling a 500KB bitmap
    // in real time dropped frames on the user's iPhone, which read
    // as chaos ('loạn y nguyên') on every previous version. A photo
    // over 200KB means the heavy originals came back. (The photos
    // are static now, but they still have to load fast.)
    for (const s of SCENES) {
      const size = statSync(join(ASSETS, s.img)).size;
      expect(size, `${s.img} is light`).toBeLessThanOrEqual(200 * 1024);
    }
  });

  it('no scene uses the hallway photo', () => {
    // The dark hallway sat on screen for ~2s between two bright
    // rooms and read as a black flash on the user's iPhone. It is
    // no longer part of the journey.
    for (const s of SCENES) {
      expect(s.img).not.toBe('hallway.webp');
    }
  });

  it('every leg clip exists, is a real MP4, and is light', () => {
    // The clips are pre-rendered with ffmpeg (a slow push-in, a
    // crossfade, a settle) — each exactly 3.0s, 1200×800, H.264.
    // A clip over 1MB would be too heavy to preload on a phone.
    for (const file of LEG_VIDEOS) {
      const path = join(ASSETS, file);
      expect(existsSync(path), `${file} exists`).toBe(true);
      expect(isMp4(path), `${file} is an MP4`).toBe(true);
      const size = statSync(path).size;
      expect(size, `${file} is light`).toBeLessThanOrEqual(1024 * 1024);
      expect(size, `${file} is not empty`).toBeGreaterThan(0);
    }
    // All four clips together stay small enough to preload.
    const total = LEG_VIDEOS.reduce((sum, f) => sum + statSync(join(ASSETS, f)).size, 0);
    expect(total).toBeLessThanOrEqual(3 * 1024 * 1024);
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
