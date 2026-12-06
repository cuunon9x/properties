// @vitest-environment jsdom
// React 19's act() (used to flush the flight's leg timers) needs
// this flag in a bare Vitest environment.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
// Mounted-App smoke checks: the locked click-driven flight — the
// nav, the hero, the click hint, and flying from room to room by
// clicking the stage (or a key), through the chapter doorways to
// the reserve panel with its mailto button.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { act } from 'react';
import App from '../src/App';
import { reserveHref } from '../src/data/scenes';
import { CHAPTER_MS, FLIGHT_MS } from '../src/lib/flight';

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
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
    // One visible base photo + one hidden preload <img> per
    // unique photo (7 total, 6 unique files — the living-room photo
    // is shared by its chapter and the room).
    expect(imgs.length).toBe(7);
    // Exactly one photo is visible on mount — the base photo. The
    // reveal photo only appears during a flight, growing over it.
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

  it('the doorway reveal grows the next room over the current one — both fully opaque', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const baseImg = () =>
      container.querySelector('#flight .photo:not(.photo-reveal) > .photo-img') as HTMLImageElement;
    const revealImg = () =>
      container.querySelector('#flight .photo-reveal > .photo-img') as HTMLImageElement | null;

    // On mount only the base photo (tower) is visible; no reveal.
    expect(baseImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(revealImg()).toBeNull();

    fireEvent.click(stage);
    // During the flight the reveal (pool) grows over the base
    // (tower). Both are fully opaque — neither photo has an opacity
    // animation, so the two photos can never blend into a
    // double-exposure.
    const reveal = container.querySelector('#flight .photo-reveal') as HTMLElement;
    expect(reveal).toBeTruthy();
    expect(revealImg()?.getAttribute('src')).toContain('pool-deck.webp');
    expect(baseImg().getAttribute('src')).toContain('hero-tower.webp');
    expect(reveal.style.opacity).toBe('');
    expect(
      (container.querySelector('#flight .photo:not(.photo-reveal)') as HTMLElement).style.opacity,
    ).toBe('');
    // The flight lands on the pool; the reveal is gone and the
    // base is the pool.
    await waitLeg(FLIGHT_MS);
    expect(landedScenes(container)).toEqual(['pool']);
    expect(baseImg().getAttribute('src')).toContain('pool-deck.webp');
    expect(revealImg()).toBeNull();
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

  it('clicking through a chapter doorway lands on the room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    await waitLeg(FLIGHT_MS); // tower -> pool
    fireEvent.click(stage); // pool -> "Step inside." doorway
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
