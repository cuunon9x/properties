// SARAB — the scroll journey, in the order the reel shows it.
// Everything here comes from the Samana Studio reel
// (facebook.com/reel/1163828072917694, ~15s, 'Websites in 2027').
// No prices, availability, address or booking flow are invented:
// the reel shows 'Price on request' only.

export type SceneKind = 'hero' | 'photo' | 'chapter' | 'closing';

export interface Scene {
  /** Anchor id. Only hero / living / suites are nav targets. */
  id: string;
  kind: SceneKind;
  /** File under public/assets/. */
  img: string;
  /** Tiny uppercase label above the headline. */
  eyebrow?: string;
  /** The big display headline. */
  title: string;
  /** The quiet subline under the headline. */
  sub?: string;
  /** Short descriptive paragraph (only where the reel shows one). */
  body?: string;
}

export const SCENES: Scene[] = [
  {
    id: 'tower',
    kind: 'hero',
    img: 'hero-tower.webp',
    eyebrow: 'SARAB — THE GULF',
    title: 'SARAB',
    sub: 'A residence above the Gulf',
    body: 'Penthouse 01',
  },
  {
    id: 'pool',
    kind: 'photo',
    img: 'pool-deck.webp',
    title: '…a hundred metres above the shoreline.',
  },
  {
    id: 'step-inside',
    kind: 'chapter',
    img: 'living-room.webp',
    title: 'Step inside.',
  },
  {
    id: 'living',
    kind: 'photo',
    img: 'living-room.webp',
    eyebrow: '01 — ARRIVAL',
    title: 'The Living Room',
    body: 'Double-height, in travertine and warm wood, open to the Gulf.',
  },
  {
    id: 'further-in',
    kind: 'chapter',
    // The pass-through shows the SUITE photo, not a hallway: the
    // old dark hallway sat on screen for ~2s between two bright
    // rooms and read as a black flash on the user's iPhone. Like
    // 'step-inside' (which shares the living-room photo), this
    // chapter shares its destination room's photo, so the flight
    // flies straight from the living room into the suite.
    img: 'master-suite.webp',
    title: 'Further in.',
  },
  {
    id: 'suites',
    kind: 'photo',
    img: 'master-suite.webp',
    eyebrow: 'PENTHOUSE 01',
    title: 'The Master Suite',
    sub: 'Wake to the sea. Fall asleep to it.',
  },
  {
    id: 'reserve',
    kind: 'closing',
    img: 'suite-detail.webp',
    title: 'Not a mirage.',
  },
];

export function sceneById(id: string): Scene | undefined {
  return SCENES.find((s) => s.id === id);
}

/** The fixed top navigation. Each link scrolls to its scene. */
export const NAV_LINKS = [
  { label: 'TOWER', target: 'tower' },
  { label: 'LIVING', target: 'living' },
  { label: 'SUITES', target: 'suites' },
] as const;

/** Spec chips on the closing reserve panel — exactly what the reel shows. */
export const RESERVE_SPECS = [
  '4 Bedrooms',
  'Private Infinity Pool',
  'Price on request',
] as const;

export const RESERVE_EMAIL = 'reserve@sarab.example';

export function reserveHref(): string {
  return `mailto:${RESERVE_EMAIL}?subject=${encodeURIComponent(
    'Private viewing — SARAB Penthouse 01',
  )}`;
}
