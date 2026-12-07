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
import { CUT_AT, DISSOLVE_MS, LEG_MS } from '../src/lib/flight';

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

/**
 * Advance fake time in small steps, so Motion's rAF-driven
 * animation loop progresses. The flight sequence awaits
 * `animate()` promises, which only resolve when the loop ticks —
 * a single large jump does not drive the loop in jsdom (the scale
 * stays at 1 and the sequence never completes), while 100ms steps
 * let every phase run to completion. In a real browser rAF fires
 * at 60fps, so this is a test-harness artifact, not a product
 * behaviour. Use this wherever the test waits for a leg to land
 * or reads the photo's live scale.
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

  it('the drone flies in, dissolves through at the peak, and reveals the next room', async () => {
    // At the pass-through the incoming room DISSOLVES in over the
    // outgoing one (~280ms) instead of a hard src flip: a hard flip
    // read as a visible cut on the user's iPhone, so the room
    // appeared suddenly ('loạn y nguyên' on every previous
    // version). During the dissolve there are two photo layers;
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
    const zOf = (el: HTMLElement): number => {
      const m = /translateZ\((-?[\d.]+)px\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 0;
    };
    const rxOf = (el: HTMLElement): number => {
      const m = /rotateX\((-?[\d.]+)deg\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 0;
    };

    // On mount the single photo is the tower.
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(dissolveLayer()).toBeNull();
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);

    fireEvent.click(stage);
    // Before the pass-through the single photo is still the tower,
    // flying in. There is still only one photo element.
    await waitLeg(LEG_MS * CUT_AT - 1);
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
    // between 0 and 1), and both layers share the same 3D pose —
    // they bind the same zMV / scaleMV / rxMV, so they fly
    // identically and the morph does not slide, tilt or float
    // relative to the base.
    await waitLeg(DISSOLVE_MS / 2);
    const opacity = parseFloat(dissolveLayer()?.style.opacity || '0');
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    const basePhoto = container.querySelector(
      '#flight .photo:not(.photo-dissolve)',
    ) as HTMLElement;
    expect(scaleOf(dissolveLayer()!)).toBeCloseTo(scaleOf(basePhoto), 1);
    expect(zOf(dissolveLayer()!)).toBeCloseTo(zOf(basePhoto), 0);
    expect(rxOf(dissolveLayer()!)).toBeCloseTo(rxOf(basePhoto), 0);
    // After the dissolve the base flips to the pool and the
    // dissolve layer unmounts — back to one photo. The dissolve
    // runs 280ms from the pass-through (~800ms), but Motion
    // completes an animation on the next rAF tick after its end
    // time, so the cut can land up to ~16ms after 1080ms — the
    // +20ms slack is that tick granularity, not product slowness.
    await waitLeg(DISSOLVE_MS / 2 + 20);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(dissolveLayer()).toBeNull();
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
    // The flight lands on the pool; the single photo is the pool.
    // Same tick granularity on the reveal (800ms from ~800ms):
    // allow a little past 1600ms for the leg to complete.
    await waitLeg(LEG_MS * (1 - CUT_AT) - DISSOLVE_MS + 20);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(container.querySelectorAll('#flight .photo-img').length).toBe(1);
  });

  it('the drone flies in 3D: translateZ pulls back then drives forward, rotateX tilts and levels', async () => {
    // The user said it plainly: every version so far was only a
    // 2D zoom (a flat photo getting bigger), not a 3D drone. The
    // flight is now a real 3D move under a stage perspective:
    // the photo pulls back to a far, nose-down pose (z -600,
    // rotateX 6°) and then dives forward to the peak (z 0,
    // level), and the apparent growth comes from the perspective,
    // not the scale. Read the transform off the element: the
    // depth (translateZ) and the pitch (rotateX) must provably
    // move during the flight, and the photo must settle back to
    // its rest hover (z -150, level, scale 1) on landing.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photo = () => container.querySelector('#flight .photo') as HTMLElement;
    const scaleOf = (el: HTMLElement): number => {
      const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 1;
    };
    const zOf = (el: HTMLElement): number => {
      const m = /translateZ\((-?[\d.]+)px\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 0;
    };
    const rxOf = (el: HTMLElement): number => {
      const m = /rotateX\((-?[\d.]+)deg\)/.exec(el.style.transform);
      return m ? parseFloat(m[1]) : 0;
    };
    expect(scaleOf(photo())).toBe(1);
    fireEvent.click(stage);
    // ~300ms into the 800ms fly-in (the wind-up, ~200ms, then the
    // dive): the camera has pulled back deep and is pitched down.
    // Loose bounds — the ease-in starts slow, so the exact depth
    // at 300ms depends on the rAF tick — but it must clearly have
    // pulled back from its rest hover and tilted.
    await waitLeg(300);
    expect(zOf(photo())).toBeLessThan(-200);
    expect(rxOf(photo())).toBeGreaterThan(1);
    // ~700ms into the fly-in (approaching the peak): the camera
    // has driven forward from the far pose and is levelling out,
    // and the scale is well on its way to its 1.5x peak.
    await waitLeg(400);
    expect(zOf(photo())).toBeGreaterThan(-400);
    expect(rxOf(photo())).toBeLessThan(5);
    expect(scaleOf(photo())).toBeGreaterThan(1.3);
    // After the flight lands, the photo settles back to its rest
    // hover: z -150, level, scale 1.
    await waitLeg(LEG_MS);
    expect(zOf(photo())).toBeCloseTo(-150, 0);
    expect(rxOf(photo())).toBeCloseTo(0, 0);
    expect(scaleOf(photo())).toBe(1);
  });

  it('the drone zoom actually runs: the photo scale rises toward 1.5 mid-flight and settles to 1', async () => {
    // Regression test for the bug that shipped: the scale keyframes
    // were configured (1 → 2.2 → 1) but never rendered in a real
    // Chrome — the photo was never caught above 1.2x, so the
    // midpoint swap was an unmasked hard cut. The zoom is now driven
    // imperatively (direct animate() calls in the click handler),
    // so the scale must provably change during the flight. Read it
    // off the element's inline transform: mid fly-in it is well on
    // its way to the 1.5x peak, and after landing it is back at 1.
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
    // 700ms into the 1600ms leg (the fly-in is 800ms): the zoom is
    // well on its way to its 1.5x peak. Advance in small steps so
    // Motion's rAF loop progresses (see waitLeg).
    await waitLeg(700);
    expect(scaleOf(photo())).toBeGreaterThan(1.3);
    // After the flight lands, the photo settles back to scale 1.
    await waitLeg(LEG_MS);
    expect(scaleOf(photo())).toBe(1);
  });

  it('the living → suite flight flies straight into the suite — no dark hallway in between', async () => {
    // Living → suite used to pass through the dark hallway: the
    // screen went dark for ~2s between two bright rooms, reading
    // as a black flash on the user's iPhone ('loạn'). Now the
    // "Further in." pass-through shows the suite photo directly:
    // leg 0 (living → suite) is the one photo-change leg — it
    // flies in toward the 1.5x peak and dissolves into the suite
    // — and leg 1 is the same photo (a drift into the room).
    // The hallway photo must never appear.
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
    await waitLeg(LEG_MS); // pool
    click(); // "Step inside."
    await waitLeg(LEG_MS);
    await waitLeg(LEG_MS); // living
    expect(landedScenes(container)).toEqual(['living']);
    click(); // "Further in." — leg 0: living → suite (photo-change)
    // 700ms into the 1600ms leg (fly-in is 800ms): the zoom is
    // well on its way to its 1.5x peak.
    await waitLeg(700);
    expect(scaleOf(photo())).toBeGreaterThan(1.3);
    await waitLeg(LEG_MS - 700);
    // Leg 0 landed on the suite photo — never the hallway.
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    expect(photoImg().getAttribute('src')).not.toContain('hallway.webp');
    // Leg 1: same photo (a drift into the room). It lands on the
    // suite with the suite photo still showing.
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    expect(photoImg().getAttribute('src')).not.toContain('hallway.webp');
  });

  it('the pool → living chapter leg flies in deep — the Step inside. pass-through is slow and smooth', async () => {
    // The pool → living 'Step inside.' chapter leg was the chaotic
    // one on the user's phone ('loạn xạ lúc vào step'). Every leg
    // is now the same 1600ms, so the fly-in and the reveal each
    // have 800ms and read as a slow drone move. This test proves
    // the zoom reaches deep on THIS leg (not just on the room legs).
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
    await waitLeg(LEG_MS); // pool
    expect(landedScenes(container)).toEqual(['pool']);
    click(); // "Step inside." — leg 0: pool → living-room (chapter)
    // 700ms into the 1600ms leg (fly-in is 800ms): the zoom is
    // well on its way to its 1.5x peak.
    await waitLeg(700);
    expect(scaleOf(photo())).toBeGreaterThan(1.3);
    // The leg completes: the photo flipped to the living room at
    // the pass-through, and the room leg settles onto it.
    await waitLeg(LEG_MS - 700);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    await waitLeg(LEG_MS);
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
      // Past the midpoint (800ms of the 1600ms leg) — but the decode
      // is still pending, so the dissolve must NOT have started and
      // the base must still be the tower.
      await waitLeg(LEG_MS * CUT_AT + 100);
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
      await waitLeg(LEG_MS);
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
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(screen.getByText('Click to continue')).toBeTruthy();
    expect(screen.getByRole('button', { name: /back to the previous room/i })).toBeTruthy();
  });

  it('clicking through a chapter pass-through lands on the room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    await waitLeg(LEG_MS); // tower -> pool
    fireEvent.click(stage); // pool -> "Step inside." pass-through
    expect(layerMode(container, 'step-inside')).toBe('incoming');
    expect(layerMode(container, 'pool')).toBe('outgoing');
    await waitLeg(LEG_MS);
    expect(layerMode(container, 'living')).toBe('incoming');
    expect(layerMode(container, 'step-inside')).toBe('outgoing');
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(screen.getByText('The Living Room')).toBeTruthy();
  });

  it('the whole journey runs on clicks, ending at the reserve panel — then Back all the way home', async () => {
    // THE regression test for the bug the user reported on the
    // rebuilt version: 'click lần 1 ổn click lần 2-3 fail' — the
    // FIRST click flies fine, the SECOND and THIRD clicks FAIL.
    // The old mechanism (animation controls + a separate leg-driver
    // effect, coupled only through React state) could only stay in
    // step for one leg, so later legs never started properly on
    // the user's iPhone. The flight is now one self-contained async
    // sequence per click, so EVERY click must run a complete flight
    // and land — forward through the whole journey AND back again.
    // This test clicks through every leg (tower → pool → living →
    // suite → reserve), then Back through every room to the tower,
    // and proves each leg lands and the photo changes correctly.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const click = () => fireEvent.click(stage);
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;
    const backBtn = () =>
      screen.getByRole('button', { name: /back to the previous room/i });

    click();
    await waitLeg(LEG_MS); // pool — click 1
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    click(); // "Step inside." — click 2
    await waitLeg(LEG_MS);
    expect(layerMode(container, 'living')).toBe('incoming');
    await waitLeg(LEG_MS); // living
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    click(); // "Further in." — click 3
    await waitLeg(LEG_MS);
    expect(layerMode(container, 'suites')).toBe('incoming');
    await waitLeg(LEG_MS); // suites
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    click(); // click 4
    await waitLeg(LEG_MS); // reserve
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
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['reserve']);
    // Back all the way home: reserve → suites → living → pool → tower.
    fireEvent.click(backBtn());
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(photoImg().getAttribute('src')).toContain('master-suite.webp');
    fireEvent.click(backBtn());
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
    fireEvent.click(backBtn());
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    fireEvent.click(backBtn());
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['tower']);
    expect(photoImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(screen.getByText('Click to step inside')).toBeTruthy();
  });

  it('rapid clicks during a flight start only one flight', async () => {
    // A second click while a flight is running must be ignored —
    // it must not start a second sequence, which would fight the
    // first one for the photo and the scale. The guard is three
    // deep (handler, reducer, sequence flag), so hammering the
    // stage mid-flight still lands exactly one room.
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const photoImg = () =>
      container.querySelector('#flight .photo > .photo-img') as HTMLImageElement;

    fireEvent.click(stage);
    fireEvent.click(stage);
    fireEvent.click(stage);
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(photoImg().getAttribute('src')).toContain('pool-deck.webp');
    // And the next click after landing still flies.
    fireEvent.click(stage);
    await waitLeg(LEG_MS);
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['living']);
    expect(photoImg().getAttribute('src')).toContain('living-room.webp');
  });

  it('the back control flies to the previous room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    await waitLeg(LEG_MS); // pool
    fireEvent.click(screen.getByRole('button', { name: /back to the previous room/i }));
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['tower']);
    expect(screen.getByText('Click to step inside')).toBeTruthy();
  });

  it('a nav link flies directly to its room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);

    fireEvent.click(screen.getByRole('link', { name: 'SUITES' }));
    expect(layerMode(container, 'suites')).toBe('incoming');
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['suites']);
    expect(screen.getByText('The Master Suite')).toBeTruthy();
  });

  it('the Right arrow key steps in, the Left arrow key steps back', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    expect(layerMode(container, 'pool')).toBe('incoming');
    await waitLeg(LEG_MS);
    fireEvent.keyDown(stage, { key: 'ArrowLeft' });
    await waitLeg(LEG_MS);
    expect(landedScenes(container)).toEqual(['tower']);
  });
});
