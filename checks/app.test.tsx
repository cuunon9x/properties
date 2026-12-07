// @vitest-environment jsdom
// React 19's act() (used to flush the flight's leg timers) needs
// this flag in a bare Vitest environment.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
// Mounted-App smoke checks: the locked click-driven flight — the
// nav, the hero, the click hint, and flying from room to room by
// clicking the stage (or a key), through the chapter pass-throughs
// to the reserve panel with its mailto button.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { act } from 'react';
import App from '../src/App';
import { reserveHref } from '../src/data/scenes';
import { CHAPTER_MS, CHAPTER_MS_MOBILE, CUT_AT, DISSOLVE_MS, FLIGHT_MS, FLIGHT_MS_MOBILE, legMsFor } from '../src/lib/flight';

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
  // backward, which stalls the loop so the photo scale never
  // updates in later tests. (Fake timers are per-file in Vitest,
  // so this does not leak into logic.test.ts.)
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

/** Fast-forward the flight's leg timer (the clock that lands a leg). */
async function waitLeg(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/**
 * Advance fake time in small steps, so Motion's rAF-driven animation
 * loop progresses. A single large jump does not drive the imperative
 * animation in jsdom (the scale stays at 1), while 100ms steps let
 * it run to the peak — in a real browser rAF fires at 60fps, so this
 * is a test-harness artifact, not a product behaviour. Use this
 * wherever the test reads the photo's live scale.
 */
async function advanceMs(ms: number): Promise<void> {
  const step = 100;
  let remaining = ms;
  while (remaining > 0) {
    const n = Math.min(step, remaining);
    await waitLeg(n);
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
    // unique photo (7 total, 6 unique files — the living-room photo
    // is shared by its chapter and the room).
    expect(imgs.length).toBe(7);
    // Exactly one photo is visible on mount — the tower. There is
    // only ever one visible photo element (no reveal element),
    // even during a flight.
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
    const srcs = imgs.map((i) => i.getAttribute('src'));
    for (const file of [
      'hero-tower.webp',
      'pool-deck.webp',
      'living-room.webp',
      'hallway.webp',
      'master-suite.webp',
      'suite-detail.webp',
    ]) {
      expect(srcs.some((s) => s?.endsWith(`assets/${file}`))).toBe(true);
    }
  });

  it('the drone flies in, dissolves through at the peak, and reveals the next room', async () => {
    // At the pass-through the incoming room DISSOLVES in over the
    // outgoing one (~280ms) instead of a hard src flip: at the
    // 1.5x mobile peak the image is still recognisable, so a hard
    // flip read as a visible cut on the user's iPhone ('vẫn loạn'
    // even after the gentler zoom and slower legs on the fresh
    // ?v=3 link). During the dissolve there are two photo layers;
    // outside it there is one, so no double-exposure can linger.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photoImg = () =>
      container.querySelector(
        '#flight .photo:not(.photo-dissolve) > .photo-img',
      ) as HTMLImageElement;
    const dissolveImg = () =>
      container.querySelector('#flight .photo-dissolve > .photo-img') as HTMLImageElement | null;
    const dissolveLayer = () =>
      container.querySelector('#flight .photo-dissolve') as HTMLElement | null;
    const scaleOf = (el: HTMLElement): number => {
      const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 1;
    };

    // On mount the single photo is the tower.
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(dissolveLayer()).toBeNull();
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);

    fireEvent.click(stage);
    // Before the pass-through the single photo is still the tower,
    // flying in deep. There is still only one photo element.
    await waitLeg(legMsFor(1) * CUT_AT - 1);
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(dissolveLayer()).toBeNull();
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
    // At the peak the dissolve starts: a second photo layer fades
    // in over the tower, showing the pool. The base is still the
    // tower — the content change is a morph, not a cut.
    await waitLeg(1);
    expect(dissolveLayer()).not.toBeNull();
    expect(dissolveImg()?.getAttribute('src')).toContain('pool-deck.webp');
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(2);
    // Mid-dissolve the incoming layer is partly visible (opacity
    // between 0 and 1), and both layers share the same zoom — they
    // are the same shot at the same scale, so the morph is clean.
    await advanceMs(DISSOLVE_MS / 2);
    const opacity = parseFloat(dissolveLayer()?.style.opacity || '0');
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    expect(scaleOf(dissolveLayer()!)).toBeCloseTo(
      scaleOf(container.querySelector('#flight .photo:not(.photo-dissolve)') as HTMLElement),
      1,
    );
    // After the dissolve the base flips to the pool and the
    // dissolve layer unmounts — back to one photo.
    await waitLeg(DISSOLVE_MS / 2 + 1);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(dissolveLayer()).toBeNull();
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
    // The flight lands on the pool; the single photo is the pool.
    await waitLeg(legMsFor(1) * (1 - CUT_AT) - DISSOLVE_MS - 1);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
  });

  it('the drone zoom actually runs: the photo scale passes 1.5 mid-flight and settles to 1', async () => {
    // Regression test for the bug that shipped: the scale keyframes
    // were configured (1 → 2.2 → 1) but never rendered in a real
    // Chrome — the photo was never caught above 1.2x, so the
    // midpoint swap was an unmasked hard cut. The zoom is now driven
    // imperatively (photoControls.start at every leg start), so the
    // scale must provably change during the flight. Read it off the
    // element's inline transform: mid fly-in it is deeply zoomed,
    // and after landing it is back at 1.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photo = () => container.querySelector('#flight .photo') as HTMLElement;
    const scaleOf = (el: HTMLElement): number => {
      const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 1;
    };
    expect(scaleOf(photo())).toBe(1);
    fireEvent.click(stage);
    // 800ms into the 1800ms leg (before the 900ms pass-through):
    // the fly-in is nearly at its deep-zoom peak. Advance in small
    // steps so Motion's rAF loop progresses (see advanceMs).
    await advanceMs(800);
    expect(scaleOf(photo())).toBeGreaterThan(1.5);
    // After the flight lands, the photo settles back to scale 1.
    await advanceMs(FLIGHT_MS);
    expect(scaleOf(photo())).toBe(1);
  });

  it('the living → suite flight flies in deep on BOTH legs — the hallway never sits static at 1x', async () => {
    // The hallway is a doorway you fly THROUGH, not a room you stop
    // in. On the user's laptop it sat static at 1x for ~1s (a dark
    // corridor with a bright slit dead centre) because the zoom did
    // not render. With the imperative zoom, both legs fly in deep:
    // leg 0 (living → hallway) and leg 1 (hallway → suite).
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photo = () => container.querySelector('#flight .photo') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const scaleOf = (el: HTMLElement): number => {
      const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 1;
    };
    const click = () => fireEvent.click(stage);
    click();
    await waitLeg(FLIGHT_MS); // pool
    click(); // "Step inside."
    await waitLeg(CHAPTER_MS);
    await waitLeg(FLIGHT_MS); // living
    expect(landedScenes(container)).toEqual(['living']);
    click(); // "Further in." — leg 0: living → hallway
    // 700ms into the 1600ms chapter leg (fly-in is 800ms): the
    // zoom is near its deep peak, well above 1.5.
    await advanceMs(700);
    expect(scaleOf(photo())).toBeGreaterThan(1.5);
    await waitLeg(CHAPTER_MS - 700);
    expect(photoImg().getAttribute('src')).toContain('hallway.webp');
    // Leg 1: hallway → suite. Mid fly-in of the 1800ms room leg
    // the zoom is deep again — it restarted at the leg boundary,
    // it did not stall at 1.
    await advanceMs(800);
    expect(scaleOf(photo())).toBeGreaterThan(1.5);
    await waitLeg(FLIGHT_MS - 800);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
  });

  it('the pool → living chapter leg flies in deep — the Step inside. pass-through is slow and smooth', async () => {
    // The pool → living 'Step inside.' chapter leg was the chaotic
    // one on the user's phone ('loạn xạ lúc vào step'): the old
    // 1000ms chapter leg squeezed the deep zoom (1 → 2.2) and the
    // reveal (2.2 → 1) into 500ms halves — a rapid flick — and the
    // cloud verification could never catch a frame above 1.5x on
    // this leg despite 9 sampling attempts. The chapter leg is now
    // 1600ms with a gentle reveal ease, so the fly-in and the
    // reveal each have 800ms and read as a slow drone move. This
    // test proves the zoom reaches deep on THIS leg (not just on
    // the room legs).
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photo = () => container.querySelector('#flight .photo') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const scaleOf = (el: HTMLElement): number => {
      const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 1;
    };
    const click = () => fireEvent.click(stage);
    click();
    await waitLeg(FLIGHT_MS); // pool
    expect(landedScenes(container)).toEqual(['pool']);
    click(); // "Step inside." — leg 0: pool → living-room (chapter)
    // 700ms into the 1600ms chapter leg (fly-in is 800ms): the
    // zoom is near its deep peak, well above 1.5.
    await advanceMs(700);
    expect(scaleOf(photo())).toBeGreaterThan(1.5);
    // The leg completes: the photo flipped to the living room at
    // the pass-through (the cut), and the room leg settles onto it.
    await waitLeg(CHAPTER_MS - 700);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    expect(screen.getByText('The Living Room')).toBeTruthy();
  });

  it('on a phone the flight is gentler: a shallower peak and a longer chapter leg', async () => {
    // On a portrait phone the landscape photo is cropped to a
    // narrow vertical slice, so a deep zoom is both more intense
    // and heavier on the GPU — the user still reported the 'Step
    // inside.' leg as chaotic ('vẫn loạn nguyên, chưa fix bất kể
    // gì') after the desktop chapter leg was fixed and verified
    // smooth. On a phone the flight peaks at 1.5x (not 2.2x) and
    // every leg lasts 2000ms (not 1800ms / 1600ms). This test
    // renders with a phone viewport (matchMedia max-width: 900px
    // matches) and proves the gentler parameters run end to end
    // through the real hook.
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockImplementation((q: string) => ({
        matches: q.includes('max-width'),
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
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photo = () => container.querySelector('#flight .photo') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const scaleOf = (el: HTMLElement): number => {
      const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 1;
    };
    const click = () => fireEvent.click(stage);

    // Tower → pool is a room leg: on a phone it lasts 2000ms and
    // peaks at 1.5x, not 1800ms / 2.2x.
    click();
    // 900ms into the 2000ms leg (fly-in is 1000ms): the zoom is
    // running — above 1.2 — but never above the 1.5x mobile peak.
    // (The scale may already touch the peak by 900ms in the mocked
    // clock, so ≤ is the bound: the peak is capped at 1.5x, which
    // is what distinguishes it from the 2.2x desktop peak.)
    await advanceMs(900);
    expect(scaleOf(photo())).toBeGreaterThan(1.2);
    expect(scaleOf(photo())).toBeLessThanOrEqual(1.5);
    // The leg is NOT done at the desktop duration (1800ms): the
    // pool has not landed yet.
    await waitLeg(900);
    expect(landedScenes(container)).toEqual([]);
    await waitLeg(FLIGHT_MS_MOBILE - 1800);
    expect(landedScenes(container)).toEqual(['pool']);

    // Pool → living 'Step inside.' is a chapter leg: on a phone
    // it lasts 2000ms (not 1600ms) and peaks at 1.5x.
    click();
    await advanceMs(900);
    expect(scaleOf(photo())).toBeGreaterThan(1.2);
    expect(scaleOf(photo())).toBeLessThanOrEqual(1.5);
    // The pass-through is at the 1000ms midpoint, not at 800ms:
    // at 900ms the photo is still the pool and no dissolve runs.
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(container.querySelector('#flight .photo-dissolve')).toBeNull();
    await waitLeg(200);
    // At 1100ms the dissolve is running: the living room is fading
    // in over the pool, but the base photo is still the pool — it
    // flips only when the dissolve completes (1280ms).
    expect(
      container.querySelector('#flight .photo-dissolve > .photo-img')?.getAttribute('src'),
    ).toContain('living-room.webp');
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    await waitLeg(DISSOLVE_MS);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    expect(container.querySelector('#flight .photo-dissolve')).toBeNull();
    // The chapter leg completes at 2000ms; the same-photo drift
    // leg (also 2000ms on a phone) then settles onto the living room.
    await waitLeg(CHAPTER_MS_MOBILE - 1100 - DISSOLVE_MS);
    expect(layerMode(container, 'living')).toBe('incoming');
    await waitLeg(FLIGHT_MS_MOBILE);
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    expect(screen.getByText('The Living Room')).toBeTruthy();
  });

  it('the midpoint dissolve waits for the incoming photo to decode — no black frame', async () => {
    // Regression test for the black flash on pool → living: the
    // living-room photo was still loading/decoding when the source
    // flipped at the midpoint, so the whole stage went black for a
    // moment. The leg driver now awaits the decode before starting
    // the dissolve. Control decode() with a deferred promise: while
    // it is pending, the dissolve must NOT start even past the
    // midpoint; once it resolves, the dissolve fires, and only
    // after it does the base photo flip.
    vi.useFakeTimers();
    let resolveDecode!: () => void;
    const decodeDeferred = new Promise<void>((resolve) => {
      resolveDecode = resolve;
    });
    const proto = window.HTMLImageElement.prototype as unknown as Record<string, unknown>;
    const origDecode = proto.decode;
    proto.decode = vi.fn().mockReturnValue(decodeDeferred);
    try {
      const { container } = render(<App />);
      const stage = container.querySelector('#flight') as HTMLElement;
      const photoImg = () =>
        container.querySelector(
          '#flight .photo:not(.photo-dissolve) > .photo-img',
        ) as HTMLImageElement;
      const dissolveLayer = () =>
        container.querySelector('#flight .photo-dissolve') as HTMLElement | null;
      const dissolveImg = () =>
        container.querySelector(
          '#flight .photo-dissolve > .photo-img',
        ) as HTMLImageElement | null;
      expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
      fireEvent.click(stage);
      // Past the midpoint (900ms of the 1800ms leg) — but the decode
      // is still pending, so the dissolve must NOT have started and
      // the base must still be the tower.
      await waitLeg(FLIGHT_MS * CUT_AT + 100);
      expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
      expect(dissolveLayer()).toBeNull();
      // The decode resolves: the dissolve starts — the incoming
      // pool fades in over the tower, but the base is still the
      // tower until the dissolve completes.
      await act(async () => {
        resolveDecode();
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(dissolveLayer()).not.toBeNull();
      expect(dissolveImg()?.getAttribute('src')).toContain('pool-deck.webp');
      expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
      // After the dissolve the base flips to the pool and the
      // dissolve layer unmounts.
      await waitLeg(DISSOLVE_MS + 10);
      expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
      expect(dissolveLayer()).toBeNull();
      // The leg completes and lands on the pool.
      await waitLeg(FLIGHT_MS);
      expect(landedScenes(container)).toEqual(['pool']);
    } finally {
      if (origDecode === undefined) {
        delete proto.decode;
      } else {
        proto.decode = origDecode;
      }
    }
  });

  it('has no back control on the hero', () => {
    render(<App />);
    expect(screen.queryByRole('button', { name: /back to the previous room/i })).toBeNull();
  });

  it('clicking the stage flies into the next room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    // During the flight the pool is incoming and the tower outgoing.
    expect(layerMode(container, 'pool')).toBe('incoming');
    expect(layerMode(container, 'tower')).toBe('outgoing');
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(screen.getByText('Click to continue')).toBeTruthy();
    expect(screen.getByRole('button', { name: /back to the previous room/i })).toBeTruthy();
  });

  it('clicking through a chapter pass-through lands on the room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    await waitLeg(FLIGHT_MS); // tower -> pool
    fireEvent.click(stage); // pool -> "Step inside." pass-through
    expect(layerMode(container, 'step-inside')).toBe('incoming');
    expect(layerMode(container, 'pool')).toBe('outgoing');
    await waitLeg(CHAPTER_MS);
    expect(layerMode(container, 'living')).toBe('incoming');
    expect(layerMode(container, 'step-inside')).toBe('outgoing');
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(screen.getByText('The Living Room')).toBeTruthy();
  });

  it('the whole journey runs on clicks, ending at the reserve panel', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const click = () => fireEvent.click(stage);

    click();
    await waitLeg(FLIGHT_MS); // pool
    expect(landedScenes(container)).toEqual(['pool']);
    click(); // "Step inside."
    await waitLeg(CHAPTER_MS);
    expect(layerMode(container, 'living')).toBe('incoming');
    await waitLeg(FLIGHT_MS); // living
    expect(landedScenes(container)).toEqual(['living']);
    click(); // "Further in."
    await waitLeg(CHAPTER_MS);
    expect(layerMode(container, 'suites')).toBe('incoming');
    await waitLeg(FLIGHT_MS); // suites
    expect(landedScenes(container)).toEqual(['suites']);
    click();
    await waitLeg(FLIGHT_MS); // reserve
    expect(landedScenes(container)).toEqual(['reserve']);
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
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['reserve']);
  });

  it('the back control flies to the previous room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    await waitLeg(FLIGHT_MS); // pool
    fireEvent.click(screen.getByRole('button', { name: /back to the previous room/i }));
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['tower']);
    expect(screen.getByText('Click to step inside')).toBeTruthy();
  });

  it('a nav link flies directly to its room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);

    fireEvent.click(screen.getByRole('link', { name: 'SUITES' }));
    expect(layerMode(container, 'suites')).toBe('incoming');
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(screen.getByText('The Master Suite')).toBeTruthy();
  });

  it('the Right arrow key steps in, the Left arrow key steps back', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    expect(layerMode(container, 'pool')).toBe('incoming');
    await waitLeg(FLIGHT_MS);
    fireEvent.keyDown(stage, { key: 'ArrowLeft' });
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['tower']);
  });
});
