// Pinned scroll-driven camera flight — timing math + navigation.
//
// The flight is one tall container (N * 100svh) with a sticky
// full-screen stage. Scroll progress p runs 0 → 1 across the
// container (useScroll offset ['start start', 'end end']). Each scene
// occupies a segment of width w = 1 / N. Scenes crossfade across the
// segment boundaries, and each photo zooms in across its own segment,
// so the camera flies forward into the next room instead of the page
// scrolling past stacked banners.

import { useEffect, useState } from 'react';
import { SCENES } from '../data/scenes';

/** Fraction of one segment spent crossfading across a boundary. */
export const CROSSFADE = 0.5;

/** Photo zoom at the end of a scene's segment (desktop). */
export const ZOOM_DESKTOP = 1.25;
/** Photo zoom on a narrow screen — less crop on a portrait phone. */
export const ZOOM_MOBILE = 1.12;

export interface Keyframes<T = number> {
  positions: number[];
  values: T[];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Half the crossfade width, in scroll progress. */
function halfFade(total: number): number {
  return (CROSSFADE / total) / 2;
}

/** Scroll progress (0–1) at the centre of a scene's segment. */
export function sceneProgress(index: number, total: number): number {
  return (index + 0.5) / total;
}

/**
 * Layer opacity for scene `index` of `total`: the first scene starts
 * visible, the last stays visible, and every boundary crossfades —
 * the outgoing scene fades out while the incoming one fades in.
 */
export function layerOpacityKeyframes(index: number, total: number): Keyframes {
  const w = 1 / total;
  const half = halfFade(total);
  const inStart = index * w - half;
  const inEnd = index * w + half;
  const outStart = (index + 1) * w - half;
  const outEnd = (index + 1) * w + half;
  const positions: number[] = [];
  const values: number[] = [];
  if (index === 0) {
    positions.push(0);
    values.push(1);
  } else {
    positions.push(clamp01(inStart), clamp01(inEnd));
    values.push(0, 1);
  }
  if (index === total - 1) {
    positions.push(1);
    values.push(1);
  } else {
    positions.push(clamp01(outStart), clamp01(outEnd));
    values.push(1, 0);
  }
  return { positions, values };
}

/**
 * Photo scale for scene `index`: 1 → zoomMax across its visible span,
 * so the incoming room starts small and the camera flies toward it.
 */
export function photoScaleKeyframes(
  index: number,
  total: number,
  zoomMax: number,
): Keyframes {
  const w = 1 / total;
  const half = halfFade(total);
  const start = clamp01(index * w - half);
  const end = clamp01((index + 1) * w + half);
  return { positions: [start, end], values: [1, zoomMax] };
}

/**
 * Copy (headline/eyebrow) opacity for scene `index`: the hero copy is
 * visible on entry, other copies fade in shortly after their scene is
 * in and fade out before the next scene takes over; the closing line
 * fades in and stays.
 */
export function copyOpacityKeyframes(index: number, total: number): Keyframes {
  const w = 1 / total;
  const half = halfFade(total);
  const inEnd = index * w + half;
  const outStart = (index + 1) * w - half;
  const lead = 0.2 * w;
  const positions: number[] = [];
  const values: number[] = [];
  if (index === 0) {
    positions.push(0);
    values.push(1);
  } else {
    positions.push(clamp01(inEnd), clamp01(inEnd + lead));
    values.push(0, 1);
  }
  if (index === total - 1) {
    positions.push(1);
    values.push(1);
  } else {
    positions.push(clamp01(outStart - lead), clamp01(outStart));
    values.push(1, 0);
  }
  return { positions, values };
}

/**
 * Copy rise for scene `index`. `rise` is the px offset (0 = no rise,
 * for reduced motion). The hero starts at rest; other copies rise in
 * and drift up slightly as they leave.
 */
export function copyYKeyframes(index: number, total: number, rise: number): Keyframes {
  const w = 1 / total;
  const half = halfFade(total);
  const inEnd = index * w + half;
  const outStart = (index + 1) * w - half;
  const lead = 0.2 * w;
  const positions: number[] = [];
  const values: number[] = [];
  if (index === 0) {
    positions.push(0);
    values.push(0);
  } else {
    positions.push(clamp01(inEnd), clamp01(inEnd + lead));
    values.push(rise, 0);
  }
  if (index === total - 1) {
    positions.push(1);
    values.push(0);
  } else {
    positions.push(clamp01(outStart - lead), clamp01(outStart));
    values.push(0, -rise * 0.6);
  }
  return { positions, values };
}

/** Reserve panel slide-up at the end of the scroll (closing scene only). */
export function panelKeyframes(): { y: Keyframes<string>; opacity: Keyframes } {
  return {
    y: { positions: [0.88, 0.97, 1], values: ['100%', '0%', '0%'] },
    opacity: { positions: [0.88, 0.97, 1], values: [0, 1, 1] },
  };
}

/** Scroll so the given scene is centred in its flight segment. */
export function scrollToScene(targetId: string): void {
  const flight = document.getElementById('flight');
  const index = SCENES.findIndex((s) => s.id === targetId);
  if (!flight || index < 0) return;
  const top = flight.getBoundingClientRect().top + window.scrollY;
  const maxScroll = flight.offsetHeight - window.innerHeight;
  window.scrollTo({
    top: top + sceneProgress(index, SCENES.length) * maxScroll,
    behavior: 'smooth',
  });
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
