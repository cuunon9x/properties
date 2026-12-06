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

  it('renders the locked stage with only the hero on mount', () => {
    const { container } = render(<App />);
    expect(container.querySelector('#flight')).toBeTruthy();
    expect(renderedScenes(container)).toEqual(['tower']);
  });

  it('renders the hero headline and the click hint on mount', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('SARAB');
    expect(screen.getByText('A residence above the Gulf')).toBeTruthy();
    expect(screen.getByText('Click to step inside')).toBeTruthy();
    // The other rooms are not in the DOM until the user flies to them.
    expect(screen.queryByText('The Living Room')).toBeNull();
    expect(screen.queryByText('Reserve a private viewing')).toBeNull();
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
    expect(renderedScenes(container)).toContain('pool');
    await waitLeg(FLIGHT_MS);
    expect(renderedScenes(container)).toEqual(['pool']);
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
    expect(renderedScenes(container)).toContain('step-inside');
    expect(screen.getByText('Step inside.')).toBeTruthy();
    await waitLeg(CHAPTER_MS);
    expect(renderedScenes(container)).toContain('living');
    await waitLeg(FLIGHT_MS);
    expect(renderedScenes(container)).toEqual(['living']);
    expect(screen.getByText('The Living Room')).toBeTruthy();
  });

  it('the whole journey runs on clicks, ending at the reserve panel', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;
    const click = () => fireEvent.click(stage);

    click();
    await waitLeg(FLIGHT_MS); // pool
    click(); // "Step inside."
    await waitLeg(CHAPTER_MS);
    await waitLeg(FLIGHT_MS); // living
    click(); // "Further in."
    await waitLeg(CHAPTER_MS);
    expect(screen.getByText('Further in.')).toBeTruthy();
    await waitLeg(FLIGHT_MS); // suites
    expect(screen.getByText('The Master Suite')).toBeTruthy();
    click();
    await waitLeg(FLIGHT_MS); // reserve
    expect(renderedScenes(container)).toEqual(['reserve']);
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
    expect(renderedScenes(container)).toEqual(['reserve']);
  });

  it('the back control flies to the previous room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.click(stage);
    await waitLeg(FLIGHT_MS); // pool
    fireEvent.click(screen.getByRole('button', { name: /back to the previous room/i }));
    await waitLeg(FLIGHT_MS);
    expect(renderedScenes(container)).toEqual(['tower']);
    expect(screen.getByText('Click to step inside')).toBeTruthy();
  });

  it('a nav link flies directly to its room', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);

    fireEvent.click(screen.getByRole('link', { name: 'SUITES' }));
    expect(renderedScenes(container)).toContain('suites');
    await waitLeg(FLIGHT_MS);
    expect(renderedScenes(container)).toEqual(['suites']);
    expect(screen.getByText('The Master Suite')).toBeTruthy();
  });

  it('the Right arrow key steps in, the Left arrow key steps back', async () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    const stage = container.querySelector('#flight') as HTMLElement;

    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    expect(renderedScenes(container)).toContain('pool');
    await waitLeg(FLIGHT_MS);
    fireEvent.keyDown(stage, { key: 'ArrowLeft' });
    await waitLeg(FLIGHT_MS);
    expect(renderedScenes(container)).toEqual(['tower']);
  });
});
