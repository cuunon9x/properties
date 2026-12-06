# SARAB — React version

A React + TypeScript build of the SARAB luxury penthouse concept site —
a single ultra-luxury seaside residence on the Gulf, told as one
continuous scroll journey. It recreates the Samana Studio Facebook Reel
(2026-12-01, ~15s, 'Websites in 2027', facebook.com/reel/1163828072917694).
It lives on the `main` branch of
[`cuunon9x/properties`](https://github.com/cuunon9x/properties) — the only
branch — and will be the live site at <https://cuunon9x.github.io/properties/>.

This project is standalone. It is NOT related to SUSHI VERSE or BAGVERSE.

## Stack

- Vite 8 + React 19 + TypeScript
- [Motion](https://motion.dev) (`motion` package) for the scroll parallax,
  the in-view reveals and the reserve sheet; CSS for the Ken Burns
  breathing on each photograph
- No data URIs: the 6 images live as files under `public/assets/`
- `base: '/properties/'` in `vite.config.ts` (GitHub Pages project path)

## Run it

```bash
npm install
npm run dev      # local dev server
npm run build    # TypeScript + Vite production build -> dist/
npm run preview  # serve the production build locally
npm test         # vitest checks (logic + mounted-app smoke)
```

## Structure

```
public/assets/*.webp   6 photorealistic renders (1920×1280)
src/data/scenes.ts     the 7 scenes, nav links, reserve specs + mailto
src/components/Nav.tsx         fixed slim nav + mobile menu overlay
src/components/SceneSection.tsx  hero / photo / chapter / closing scenes
src/App.tsx            composes nav + scenes + footer
checks/logic.test.ts   scene journey, nav targets, reserve details
checks/app.test.tsx    mounted-app smoke checks (jsdom)
```

## The journey (in the reel's order)

1. **Hero — TOWER**: bronze-slat glass tower on a beach at golden hour,
   infinity pool deck over the sea. Huge SARAB headline, 'A residence
   above the Gulf', Penthouse 01.
2. **Pool**: the camera dives to the pool deck — '…a hundred metres above
   the shoreline.'
3. **'Step inside.'** — chapter title over the living room fading in.
4. **The Living Room** ('01 — ARRIVAL'): double-height, travertine and
   warm wood, open to the Gulf.
5. **'Further in.'** — chapter title over the dark hallway.
6. **The Master Suite**: 'Wake to the sea. Fall asleep to it.'
7. **'Not a mirage.'** + the dark reserve panel: 'SARAB · PENTHOUSE 01 —
   Reserve a private viewing', 4 Bedrooms, Private Infinity Pool,
   Price on request.

## Notes

- There is no booking backend. The reserve button is a mailto to
  `reserve@sarab.example`. The price is 'Price on request' only —
  no price, availability, address or booking flow is invented.
- The small body copy and amenity chips in the reel were not fully
  legible (filmed over a laptop screen at an angle), so the site keeps
  only the text that was clearly readable.
