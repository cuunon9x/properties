// @vitest-environment jsdom
// React 19's act() (used to flush the flight's leg timers) needs
// this flag in a bare Vitest environment.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
// Mounted-App smoke checks: the locked click-driven VIDEO flight —
// the nav, the hero, the click hint, and flying from room to room
// by clicking the stage (or a key), through the chapter
// pass-throughs to the reserve panel with its mailto button.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { act } from 'react';
import App from '../src/App';
import { reserveHref } from '../src/data/scenes';
import { DISSOLVE_MS, VIDEO_MS } from '../src/lib/flight';

function stubMatchMedia() {
  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn().mockImplementation((q: string) => ({
      matches: false,
      media: q,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    })),
    writable: true,
    configurable: true,
  });
}

function stubIntersectionObserver() {
  class FakeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'IntersectionObserver', {
    value: FakeObserver,
    writable: true,
    configurable: true,
  });
}

beforeEach(() => {
  stubMatchMedia();
  stubIntersectionObserver();
  // Keep the fake clock running monotonically across tests in this
  // file: Motion's animation loop tracks time via performance.now(),
  // and toggling fake timers off/on between tests makes it jump
  // backward, which stalls the loop. (Fake timers are per-file in
  // Vitest, so this does not leak into logic.test.ts.)
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  // Do NOT call vi.useRealTimers() here (see beforeEach): restoring
  // real timers between tests breaks Motion's animation loop for
  // the next test. Tests that need real timers use them explicitly.
});

/** The scene ids currently rendered inside the locked stage. */
function renderedScenes(container: HTMLElement): string[] {
  return [...container.querySelectorAll('main [data-scene]')].map((s) =>
    s.getAttribute('data-scene'),
  ) as string[];
}

/** The scene ids whose layer is the one on screen (landed). */
function landedScenes(container: HTMLElement): string[] {
  return [...container.querySelectorAll('main [data-scene][data-mode="landed"]')].map((s) =>
    s.getAttribute('data-scene'),
  ) as string[];
}

/** The mode of one scene's layer (landed / incoming / outgoing / idle). */
function layerMode(container: HTMLElement, id: string): string | null {
  return container.querySelector(`main [data-scene="${id}"]`)?.getAttribute('data-mode') ?? null;
}

/**
 * Advance fake time in small steps, so the flight's timer and
 * Motion's rAF-driven overlay loop both progress. The flight
 * sequence awaits a plain timer (not an animation), so a single
 * large jump would resolve it — but the overlay animations still
 * run on rAF, and stepping keeps both in step. In a real browser
 * rAF fires at 60fps, so this is a test-harness artifact, not a
 * product behaviour. Use this wherever the test waits for a leg to
 * land.
 */
async function waitLeg(ms: number): Promise<void> {
  const step = 100;
  let remaining = ms;
  while (remaining > 0) {
    const n = Math.min(step, remaining);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(n);
    });
    remaining -= n;
  }
}

describe('SARAB app', () => {
  it('renders the fixed nav with wordmark, links and reserve', () => {
    render(<App />);
    expect(screen.getByLabelText(/back to the top/i).textContent).toContain('SARAB');
    expect(screen.getByRole('link', { name: 'TOWER' }).getAttribute('href')).toBe('#tower');
    expect(screen.getByRole('link', { name: 'LIVING' }).getAttribute('href')).toBe('#living');
    expect(screen.getByRole('link', { name: 'SUITES' }).getAttribute('href')).toBe('#suites');
    expect(screen.getByRole('link', { name: 'RESERVE A VIEWING' }).getAttribute('href')).toBe(
      '#reserve',
    );
  });

  it('renders the locked stage with every room mounted, only the hero landed', () => {
    const { container } = render(<App />);
    expect(container.querySelector('#flight')).toBeTruthy();
    // All rooms are mounted up front so a click never mounts a
    // fresh photo — only the hero is the landed (visible) one.
    expect(renderedScenes(container)).toEqual([
      'tower',
      'pool',
      'step-inside',
      'living',
      'further-in',
      'suites',
      'reserve',
    ]);
    expect(landedScenes(container)).toEqual(['tower']);
    expect(layerMode(container, 'living')).toBe('idle');
    expect(layerMode(container, 'reserve')).toBe('idle');
  });

  it('renders the hero headline and the click hint on mount', () => {
    const { container } = render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('SARAB');
    expect(screen.getByText('A residence above the Gulf')).toBeTruthy();
    expect(screen.getByText('Click to step inside')).toBeTruthy();
    // Every room is already mounted (photos preloaded), but only
    // the hero is landed — the living room and reserve are idle.
    expect(layerMode(container, 'living')).toBe('idle');
    expect(layerMode(container, 'reserve')).toBe('idle');
  });

  it('every room photo is mounted on load, so a click never mounts a fresh image', () => {
    const { container } = render(<App />);
    const imgs = [...container.querySelectorAll('#flight img')];
    // One visible photo + one hidden preload <img> per
    // unique photo (6 total, 5 unique files — the living-room photo
    // is shared by its chapter and the room, and the master-suite
    // photo is shared by its chapter and the room; the dark
    // hallway is no longer part of the journey).
    expect(imgs.length).toBe(6);
    // Exactly one photo is visible on mount — the tower. There is
    // only ever one visible photo element (no reveal element),
    // even during a flight.
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
    const srcs = imgs.map((i) => i.getAttribute('src'));
    for (const file of [
      'hero-tower.webp',
      'pool-deck.webp',
      'living-room.webp',
      'master-suite.webp',
      'suite-detail.webp',
    ]) {
      expect(srcs.some((s) => s?.endsWith(`assets/${file}`))).toBe(true);
    }
  });

  it('every leg clip is preloaded on load, so a click never waits on a download', () => {
    const { container } = render(<App />);
    const preloadVideos = [
      ...container.querySelectorAll('#flight .video-preload video'),
    ] as HTMLVideoElement[];
    expect(preloadVideos.length).toBe(4);
    const srcs = preloadVideos.map((v) => v.getAttribute('src'));
    for (const file of [
      'leg1-tower-pool.mp4',
      'leg2-pool-living.mp4',
      'leg3-living-suite.mp4',
      'leg4-suite-closing.mp4',
    ]) {
      expect(srcs.some((s) => s?.endsWith(`assets/${file}`))).toBe(true);
    }
    // The preload clips do not autoplay — they only buffer.
    for (const v of preloadVideos) {
      expect(v.hasAttribute('autoplay')).toBe(false);
    }
    // And no flight clip is playing while standing still.
    expect(container.querySelector('#flight video.flight-video')).toBeNull();
  });

  it('the base photo is static — no realtime transform on a photo anymore', () => {
    // The whole point of the video flight: the photo never moves.
    // The motion is baked into the video clip (decoded by
    // hardware). A transform on the photo would be the old bug —
    // realtime re-sampling of a large bitmap on the user's iPhone
    // is exactly what read as 'loạn xạ'. The photo element must
    // carry no transform at all, on mount or mid-flight.
    const { container } = render(<App />);
    const photo = () => container.querySelector('#flight .photo') as HTMLElement;
    expect(photo().style.transform).toBe('');
    expect(photo().style.scale).toBe('');
  });

  it('clicking the stage plays the tower → pool clip, then lands on the pool still', async () => {
    // The flight IS a video: one click mounts the leg's clip
    // (muted, playsInline, autoplay) on top of the destination
    // still, which flips in underneath at the same instant. When
    // the 3.0s clip ends, the clip unmounts and the pool still —
    // the clip's last frame — is revealed with no jump.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;

    // On mount the single photo is the tower and no clip plays.
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(flightVideo()).toBeNull();

    fireEvent.click(stage);
    // The clip mounts at once: the right clip for this leg, muted
    // and inline so it can autoplay, and the destination still
    // flips in underneath it immediately.
    expect(flightVideo()).not.toBeNull();
    expect(flightVideo()?.getAttribute('src')).toContain('leg1-tower-pool.mp4');
    // React sets `muted` on a video as a DOM property, not an
    // attribute (the attribute alone does not mute in some
    // browsers), so assert the properties, not the attributes.
    expect(flightVideo()?.muted).toBe(true);
    expect(flightVideo()?.playsInline).toBe(true);
    expect(flightVideo()?.autoplay).toBe(true);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    // During the flight the pool is incoming and the tower outgoing.
    expect(layerMode(container, 'pool')).toBe('incoming');
    expect(layerMode(container, 'tower')).toBe('outgoing');
    // The photo stays static while the clip plays — no transform.
    const photo = container.querySelector('#flight .photo') as HTMLElement;
    expect(photo.style.transform).toBe('');
    // Halfway through the clip it is still playing.
    await waitLeg(VIDEO_MS / 2);
    expect(flightVideo()).not.toBeNull();
    expect(flightVideo()?.getAttribute('src')).toContain('leg1-tower-pool.mp4');
    // After the clip ends the flight lands on the pool: the clip
    // unmounts and the pool still shows.
    await waitLeg(VIDEO_MS / 2 + 20);
    expect(flightVideo()).toBeNull();
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(screen.getByText('Click to continue')).toBeTruthy();
    expect(screen.getByRole('button', { name: /back to the previous room/i })).toBeTruthy();
  });

  it('clicking through a chapter pass-through plays the pool → living clip and lands on the living room', async () => {
    // Pool → living is the "Step inside." chapter leg: the clip
    // plays (pool deck dissolving into the living room), the
    // chapter line is the incoming overlay during the clip, and
    // the flight lands on the living room with its still.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;

    fireEvent.click(stage);
    await waitLeg(VIDEO_MS); // tower -> pool
    expect(landedScenes(container)).toEqual(['pool']);
    fireEvent.click(stage); // pool -> "Step inside."
    // The pool → living clip plays, and the chapter is incoming.
    expect(flightVideo()?.getAttribute('src')).toContain('leg2-pool-living.mp4');
    expect(layerMode(container, 'step-inside')).toBe('incoming');
    expect(layerMode(container, 'pool')).toBe('outgoing');
    // The destination still (the living room) is already underneath.
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    await waitLeg(VIDEO_MS);
    expect(flightVideo()).toBeNull();
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    expect(screen.getByText('The Living Room')).toBeTruthy();
  });

  it('the living → suite flight plays the living → suite clip — no dark hallway in between', async () => {
    // Living → suite used to pass through the dark hallway: the
    // screen went dark for ~2s between two bright rooms, reading
    // as a black flash on the user's iPhone ('loạn'). Now the
    // "Further in." clip flies straight from the living room into
    // the suite — the clip itself dissolves living-room into
    // master-suite, and the hallway photo never appears.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;
    const click = () => fireEvent.click(stage);
    click();
    await waitLeg(VIDEO_MS); // pool
    click(); // "Step inside."
    await waitLeg(VIDEO_MS); // living
    expect(landedScenes(container)).toEqual(['living']);
    click(); // "Further in."
    expect(flightVideo()?.getAttribute('src')).toContain('leg3-living-suite.mp4');
    expect(layerMode(container, 'further-in')).toBe('incoming');
    await waitLeg(VIDEO_MS);
    expect(flightVideo()).toBeNull();
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    expect(photoImg().getAttribute('src')).not.toContain('hallway.webp');
  });

  it('the whole journey runs on clicks, ending at the reserve panel — then Back all the way home', async () => {
    // THE regression test for the bug the user reported on the
    // rebuilt version: 'click lần 1 ổn click lần 2-3 fail' — the
    // FIRST click flies fine, the SECOND and THIRD clicks FAIL.
    // The old mechanism (animation controls + a separate leg-driver
    // effect, coupled only through React state) could only stay in
    // step for one leg, so later legs never started properly on
    // the user's iPhone. The flight is now one self-contained async
    // sequence per click (a timer + a video clip), so EVERY click
    // must run a complete flight and land — forward through the
    // whole journey AND back again. Forward legs play their clip
    // (3.0s); back legs dissolve (400ms), because the clips are
    // forward-only.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const click = () => fireEvent.click(stage);
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;
    const backBtn = () =>
      screen.getByRole('button', { name: /back to the previous room/i });

    click();
    expect(flightVideo()?.getAttribute('src')).toContain('leg1-tower-pool.mp4');
    await waitLeg(VIDEO_MS); // pool — click 1
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    click(); // "Step inside." — click 2
    expect(flightVideo()?.getAttribute('src')).toContain('leg2-pool-living.mp4');
    await waitLeg(VIDEO_MS); // living
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    click(); // "Further in." — click 3
    expect(flightVideo()?.getAttribute('src')).toContain('leg3-living-suite.mp4');
    await waitLeg(VIDEO_MS); // suites
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    click(); // click 4
    expect(flightVideo()?.getAttribute('src')).toContain('leg4-suite-closing.mp4');
    await waitLeg(VIDEO_MS); // reserve
    expect(landedScenes(container)).toEqual(['reserve']);
    expect(photoImg().getAttribute('src')).toContain('suite-detail.webp');
    expect(screen.getByText('Not a mirage.')).toBeTruthy();
    expect(screen.getByText('Reserve a private viewing')).toBeTruthy();
    expect(screen.getByText('4 Bedrooms')).toBeTruthy();
    expect(screen.getByText('Private Infinity Pool')).toBeTruthy();
    expect(screen.getByText('Price on request')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Reserve a viewing' }).getAttribute('href')).toBe(
      reserveHref(),
    );
    // At the end there is nowhere further to fly to.
    click();
    await waitLeg(VIDEO_MS);
    expect(landedScenes(container)).toEqual(['reserve']);
    // Back all the way home: reserve → suites → living → pool →
    // tower. Back is a dissolve (400ms), not a clip.
    fireEvent.click(backBtn());
    expect(flightVideo()).toBeNull();
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    fireEvent.click(backBtn());
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    fireEvent.click(backBtn());
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    fireEvent.click(backBtn());
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['tower']);
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(screen.getByText('Click to step inside')).toBeTruthy();
  });

  it('rapid clicks during a flight start only one flight', async () => {
    // A second click while a flight is running must be ignored —
    // it must not start a second sequence, which would fight the
    // first one for the video and the photo. The guard is three
    // deep (handler, reducer, sequence flag), so hammering the
    // stage mid-flight still lands exactly one room.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;

    fireEvent.click(stage);
    fireEvent.click(stage);
    fireEvent.click(stage);
    expect(flightVideo()?.getAttribute('src')).toContain('leg1-tower-pool.mp4');
    await waitLeg(VIDEO_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    // And the next click after landing still flies.
    fireEvent.click(stage);
    expect(flightVideo()?.getAttribute('src')).toContain('leg2-pool-living.mp4');
    await waitLeg(VIDEO_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
  });

  it('the back control dissolves to the previous room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;

    fireEvent.click(stage);
    await waitLeg(VIDEO_MS); // pool
    fireEvent.click(screen.getByRole('button', { name: /back to the previous room/i }));
    // Back is a dissolve, not a clip — no video plays.
    expect(flightVideo()).toBeNull();
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['tower']);
    expect(screen.getByText('Click to step inside')).toBeTruthy();
  });

  it('a nav link dissolves directly to its room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const flightVideo = () =>
      container.querySelector('#flight video.flight-video') as HTMLVideoElement | null;

    fireEvent.click(screen.getByRole('link', { name: 'SUITES' }));
    expect(layerMode(container, 'suites')).toBe('incoming');
    // A nav jump is a dissolve, not a clip.
    expect(flightVideo()).toBeNull();
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(screen.getByText('The Master Suite')).toBeTruthy();
  });

  it('the Right arrow key steps in, the Left arrow key steps back', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    expect(layerMode(container, 'pool')).toBe('incoming');
    await waitLeg(VIDEO_MS);
    fireEvent.keyDown(stage, { key: 'ArrowLeft' });
    await waitLeg(DISSOLVE_MS);
    expect(landedScenes(container)).toEqual(['tower']);
  });
});
