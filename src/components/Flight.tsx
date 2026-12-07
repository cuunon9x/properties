import { useEffect } from 'react';
import { motion, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
  CHAPTER_COPY_AT,
  decodePhoto,
  FLIGHT_EASE,
  OPACITY_INCOMING,
  OPACITY_OUTGOING,
  type FlightController,
} from '../lib/flight';
import { RESERVE_SPECS, reserveHref, SCENES, type Scene } from '../data/scenes';

const SCRIM: Record<Scene['kind'], string> = {
  hero: 'scrim-hero',
  photo: 'scrim-photo',
  chapter: 'scrim-chapter',
  closing: 'scrim-closing',
};

type LayerMode = 'landed' | 'incoming' | 'outgoing' | 'idle';

interface LayerProps {
  scene: Scene;
  mode: LayerMode;
  legMs: number;
  onNavigate: (id: string) => void;
}

/**
 * One room's OVERLAY: scrim + copy. The photo is NOT here — the
 * stage holds a single photo element (see Flight). This layer only
 * dissolves the tint and the text, so it can never show a second
 * photo or blend two photos.
 *
 * Overlay hand-off: a no-dip crossfade on every leg — the incoming
 * overlay is fully opaque before the outgoing leaves, so the frame
 * never dims. The overlay sits above the photo (z-index 3 for the
 * incoming/landed layer, so the new text is legible over the new
 * room; the outgoing overlay sits at z-index 1).
 */
function FlightLayer({ scene, mode, legMs, onNavigate }: LayerProps) {
  const isChapter = scene.kind === 'chapter';
  const dur = legMs / 1000;

  // The overlay. A no-dip crossfade on every leg: the incoming
  // overlay is fully opaque before the outgoing leaves. Idle
  // layers are transparent and hidden, but mounted.
  const layerOpacity: number | number[] =
    mode === 'landed'
      ? 1
      : mode === 'incoming'
        ? OPACITY_INCOMING.values
        : mode === 'outgoing'
          ? OPACITY_OUTGOING.values
          : 0;
  const layerTransition: Transition =
    mode === 'landed'
      ? { duration: 0.9, ease: 'easeOut' }
      : mode === 'idle'
        ? { duration: 0 }
        : {
            duration: dur,
            times: mode === 'incoming' ? OPACITY_INCOMING.times : OPACITY_OUTGOING.times,
            ease: mode === 'incoming' ? 'easeOut' : 'easeIn',
          };

  // Copy: the room's headline rises in late, after the
  // pass-through, as the reveal settles. A chapter line is the
  // focus, but it fades in AFTER the pass-through
  // (CHAPTER_COPY_AT, well past CUT_AT) — never at the swap
  // instant — so the text fade does not compete with the photo
  // zoom and the swap for the frame budget; the photo animation
  // has the frame to itself during the fly-in and the swap, and
  // the line appears during the reveal. Outgoing copy gets out of
  // the way fast. Idle copy stays hidden, so it is not already
  // visible when the layer fades in.
  const copyInitial = { opacity: 0, y: isChapter ? 20 : 28 };
  const copyAnimate =
    mode === 'outgoing'
      ? { opacity: 0, y: -16 }
      : mode === 'idle'
        ? { opacity: 0, y: isChapter ? 20 : 28 }
        : { opacity: 1, y: 0 };
  const copyTransition: Transition =
    mode === 'outgoing'
      ? { duration: 0.3, ease: 'easeIn' }
      : mode === 'idle'
        ? { duration: 0 }
        : {
            delay: mode === 'incoming' ? (isChapter ? CHAPTER_COPY_AT : 0.7) * dur : 0.25,
            duration: 0.5,
            ease: 'easeOut',
          };
  const copyProps = {
    initial: copyInitial,
    animate: copyAnimate,
    transition: copyTransition,
  };
  // The watermark shares the hero copy's fade but must not animate
  // `y` — its CSS translate(-50%, -50%) centres it, and a Motion
  // transform would override that.
  const markTransition: Transition =
    mode === 'outgoing'
      ? { duration: 0.3, ease: 'easeIn' }
      : mode === 'idle'
        ? { duration: 0 }
        : {
            delay: mode === 'incoming' ? 0.7 * dur : 0.25,
            duration: 0.5,
            ease: 'easeOut',
          };

  return (
    <motion.div
      className={`flight-layer scene-${scene.kind}`}
      data-scene={scene.id}
      data-mode={mode}
      initial={{ opacity: 0 }}
      animate={{ opacity: layerOpacity }}
      transition={layerTransition}
      style={{
        // The overlays sit above the single photo (z-index 0):
        // the outgoing overlay at 1, the incoming/landed overlay
        // at 3, so the new text stays legible over the new room.
        zIndex: mode === 'outgoing' ? 1 : mode === 'idle' ? 0 : 3,
        visibility: mode === 'idle' ? 'hidden' : 'visible',
      }}
      aria-label={scene.kind === 'hero' ? 'SARAB' : scene.title}
    >
      <div className={`scrim ${SCRIM[scene.kind]}`} />

      {scene.kind === 'hero' && (
        <>
          <motion.span
            className="watermark"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: mode === 'idle' || mode === 'outgoing' ? 0 : 1 }}
            transition={markTransition}
          >
            SARAB
          </motion.span>
          <motion.div className="hero-copy" {...copyProps}>
            {scene.eyebrow && <p className="eyebrow">{scene.eyebrow}</p>}
            <h1 className="hero-title">{scene.title}</h1>
            {scene.sub && <p className="hero-sub">{scene.sub}</p>}
            {scene.body && <p className="hero-tag">{scene.body}</p>}
            <a
              className="hero-cta"
              href="#reserve"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onNavigate('reserve');
              }}
            >
              Reserve
            </a>
          </motion.div>
        </>
      )}

      {scene.kind === 'chapter' && (
        <motion.div className="chapter-copy" {...copyProps}>
          <p className="chapter-line">{scene.title}</p>
        </motion.div>
      )}

      {scene.kind === 'photo' && (
        <motion.div className="photo-copy" {...copyProps}>
          {scene.eyebrow && <p className="eyebrow">{scene.eyebrow}</p>}
          <h2 className="photo-title">{scene.title}</h2>
          {scene.sub && <p className="photo-sub">{scene.sub}</p>}
          {scene.body && <p className="photo-body">{scene.body}</p>}
        </motion.div>
      )}

      {scene.kind === 'closing' && (
        <>
          <motion.div className="closing-copy" {...copyProps}>
            <p className="chapter-line">{scene.title}</p>
          </motion.div>
          <motion.div
            className="reserve-panel"
            initial={{ y: '100%', opacity: 0 }}
            animate={
              mode === 'idle'
                ? { y: '100%', opacity: 0 }
                : mode === 'outgoing'
                  ? { y: '0%', opacity: 0 }
                  : { y: '0%', opacity: 1 }
            }
            transition={
              mode === 'idle'
                ? { duration: 0 }
                : mode === 'incoming'
                  ? { delay: 0.8, duration: 0.6, ease: FLIGHT_EASE }
                  : { duration: 0.3, ease: 'easeOut' }
            }
          >
            <p className="reserve-eyebrow">SARAB · PENTHOUSE 01</p>
            <h2 className="reserve-title">Reserve a private viewing</h2>
            <ul className="reserve-specs" aria-label="Residence details">
              {RESERVE_SPECS.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            <a className="reserve-btn" href={reserveHref()} onClick={(e) => e.stopPropagation()}>
              Reserve a viewing
            </a>
            <p className="reserve-note">Released by invitation</p>
          </motion.div>
        </>
      )}
    </motion.div>
  );
}

/** One hidden <img> per unique photo, so every room is fetched and
    decoded up front and the next room's photo is ready the moment
    a leg starts. (The living-room photo is shared by its chapter
    and the room, and the master-suite photo is shared by its
    chapter and the room, so there are 5 unique photos for 7
    scenes — the dark hallway is no longer part of the journey.) */
const UNIQUE_PHOTOS: string[] = [...new Set(SCENES.map((s) => s.img))];

/**
 * The locked, click-driven camera flight — rewritten from scratch
 * a second time (2026-12-07). One fixed full-screen stage, no
 * scrolling: clicking the stage (or a key) flies the camera into
 * the next room like a DRONE. Chapter lines are pass-through beats
 * inside the flight into a room, and the reserve panel is the
 * final stop.
 *
 * One flight, one speed, one peak: every leg is 1600ms, every
 * photo-change leg flies in to 1.5x and reveals back to 1. The
 * photos are 1200×800 (~80–125KB), so the per-frame GPU cost
 * stays low on a phone — the old 1920×1280 (~500KB) bitmaps
 * dropped frames on the user's iPhone, which read as chaos
 * ('loạn y nguyên') on every previous version.
 *
 * The hand-off is a 3D DRONE fly-in, pass through, reveal — a
 * REAL 3D move, not a 2D zoom (2026-12-07). The user said it
 * plainly: 'Vẫn loạn, ko biết làm kiểu 3d drone à' — every
 * version so far only scaled a flat photo, which never feels
 * like a camera flying through space. Now the stage carries a
 * CSS perspective (1000px, see index.css) and the photo flies on
 * translateZ + scale + rotateX at once:
 *   - FLY IN: the camera pulls back to a far, slightly
 *     nose-down pose (z -600, scale 1.5, rotateX 6°), then dives
 *     to the peak (z 0, scale 1.5, level) — as if the drone is
 *     flying toward and into the building. The growth comes from
 *     the perspective (the camera moving forward), not the scale.
 *   - PASS THROUGH: at the peak (the leg's midpoint) the next
 *     room DISSOLVES in over the current one (~280ms): a second
 *     photo layer fades in while both keep the same 3D pose,
 *     then the base photo flips to the new room and the dissolve
 *     layer unmounts. At 1.5x the image is still recognisable, so
 *     the dissolve — not the zoom depth — is what makes the
 *     content change smooth. Outside the dissolve window there is
 *     a single photo, so no double-exposure can linger — and the
 *     dissolve is short on purpose, never the long crossfade that
 *     flickered.
 *   - REVEAL: the next room's photo pulls back to its rest hover
 *     (z 0 → -150, scale 1.5 → 1, level), revealing the full
 *     room — as if the drone has entered and the camera settles
 *     to show the whole living room / suite.
 *
 * WHY THIS REWRITE: the previous version drove the zoom with
 * `useAnimationControls` (a Phase 1 `start()` and a Phase 2
 * `start()` fired by React effects) plus a separate async leg
 * driver (another effect) that dispatched dissolve / cut /
 * completeLeg on timers. The two halves communicated only through
 * React state, so after the first leg the controls or the driver
 * could be left in a state where the next leg never started
 * properly — and on the user's iPhone that is exactly what
 * happened: 'click lần 1 ổn click lần 2-3 fail' (click 1 flies,
 * clicks 2–3 fail). This version has ONE mechanism instead of
 * two: the flight is a single self-contained async sequence, run
 * directly by the click handler (see `runPlan` in lib/flight.ts).
 * It calls Motion's standalone `animate()` fresh for every phase
 * and awaits each one — fly in → decode-gated dissolve (+ reveal
 * starting) → cut → reveal → complete leg — so every leg runs to
 * completion and the next leg starts from a clean state. There is
 * no controls object and no driver effect left to get stuck.
 * Each `animate()` passes a SINGLE ease (never a nested ease
 * array) and starts from the LIVE scale, exactly like the -VERSE
 * flights, which provably render in a real browser. (The zoom was
 * once declarative keyframes on a remounting element with a
 * nested ease array, and real Chrome's WAAPI path never applied
 * it — the photo was never caught above 1.2x, so the swap was an
 * unmasked hard cut.)
 *
 * The photo element is STABLE (no `key` — it never remounts), so
 * the 3D pose is never reset by a re-render. The source flips
 * (the `cut` action) only change the <img> src, which cannot
 * restart or disturb the 3D animation. The dissolve layer is a
 * second photo element, but it shares the same z / scale /
 * rotateX motion values, so it flies identically to the base.
 * The dissolve layer's opacity is bound to its own motion value,
 * driven by the same sequence.
 *
 * The midpoint dissolve is gated on the incoming photo being
 * decoded (see lib/flight.ts): it never starts while the photo is
 * still pending, so the stage never shows a black frame. Every
 * room's photo is decoded up front (see the preload below), so the
 * reveal never waits on a decode and never shows a blank. No photo
 * scale ever drops below 1 while visible, and the photos are
 * oversized 2% in CSS, so the viewport is always covered. Taps
 * cannot flash a tap highlight (see index.css).
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const {
    current,
    incoming,
    outgoing,
    flying,
    legMs,
    photo,
    dissolve,
    scaleMV,
    zMV,
    rxMV,
    dissolveMV,
  } = controller;

  const layers = SCENES.map((_scene, index) => {
    let mode: LayerMode = 'idle';
    if (flying) {
      if (index === incoming) mode = 'incoming';
      else if (index === outgoing) mode = 'outgoing';
    } else if (index === current) {
      mode = 'landed';
    }
    return { index, mode };
  });

  // The single visible photo. Its source is driven by the state
  // machine's `photo` field (flipped by the cut at the midpoint of
  // the leg). Its 3D pose is driven by the flight sequence in
  // lib/flight.ts: standalone `animate()` calls on `zMV`,
  // `scaleMV` and `rxMV`, awaited phase by phase — no animation
  // controls, no effect restarting the move. The element binds the
  // three motion values in its style (`z` = translateZ, under the
  // stage's perspective, so the camera moves forward through
  // space; `rotateX` = camera pitch), so the pose updates as the
  // sequence runs, and the source flip cannot restart or cancel
  // it. The perspective lives on `.flight` (see index.css).
  const photoSrc = asset(SCENES[photo].img);

  // Decode every room photo up front, so a click never waits on a
  // fresh decode and the midpoint dissolve never shows a black
  // frame. (The images are in the DOM — the visible photo plus the
  // preload strip below — decodePhoto() makes sure the bitmaps are
  // ready. The flight sequence awaits the decode again before
  // starting the dissolve, so it is gated on it.)
  useEffect(() => {
    for (const file of UNIQUE_PHOTOS) {
      decodePhoto(asset(file));
    }
  }, []);

  const hint =
    !flying && current !== SCENES.length - 1
      ? current === 0
        ? 'Click to step inside'
        : 'Click to continue'
      : null;

  return (
    <div
      id="flight"
      className="flight"
      onClick={controller.advance}
      tabIndex={0}
      role="group"
      aria-label="SARAB — click, or press the Right arrow key, to step inside"
    >
      {/* The base photo — the room the camera is in. STABLE: no
          `key`, so it never remounts and the zoom is never reset by
          a re-render. The source flips to the next room at the cut
          (after the dissolve), and the scale animation runs through
          that flip untouched, because it is driven by the flight
          sequence on `scaleMV` (see lib/flight.ts), not by
          declarative props or animation controls. Fully opaque at
          all times. */}
      <motion.div
        className="photo"
        style={{ scale: scaleMV, z: zMV, rotateX: rxMV, willChange: 'transform' }}
        aria-hidden="true"
      >
        <img className="photo-img" src={photoSrc} alt="" />
      </motion.div>

      {/* The dissolve layer — the incoming room fading in over the
          base photo at the pass-through. Mounted only while the
          dissolve runs (~280ms). It shares the base photo's 3D
          pose (same zMV / scaleMV / rxMV), so both photos fly
          identically, and its opacity is bound to `dissolveMV`,
          which the flight sequence animates 0 → 1 (it starts at
          0, so the layer mounts invisible — `initial` is belt and
          braces). It paints above the base because it comes later
          in the DOM (both z-index 0), and below the overlay layers
          (z-index 1/3). When the dissolve completes the base flips
          to this same shot and this layer unmounts — no visual
          change, because the base then shows the same image at the
          same 3D pose. */}
      {dissolve !== null && (
        <motion.div
          className="photo photo-dissolve"
          initial={{ opacity: 0 }}
          style={{
            scale: scaleMV,
            z: zMV,
            rotateX: rxMV,
            opacity: dissolveMV,
            willChange: 'transform, opacity',
          }}
          aria-hidden="true"
        >
          <img className="photo-img" src={asset(SCENES[dissolve].img)} alt="" />
        </motion.div>
      )}

      {layers.map(({ index, mode }) => (
        <FlightLayer
          key={SCENES[index].id}
          scene={SCENES[index]}
          mode={mode}
          legMs={legMs}
          onNavigate={controller.goToScene}
        />
      ))}

      {/* Preload every unique room photo up front (hidden), so the
          next room's photo is ready the moment a leg starts. */}
      <div className="photo-preload" aria-hidden="true">
        {UNIQUE_PHOTOS.map((file) => (
          <img key={file} src={asset(file)} alt="" />
        ))}
      </div>

      {!flying && current !== 0 && (
        <button
          type="button"
          className="back-btn"
          aria-label="Back to the previous room"
          onClick={(e) => {
            e.stopPropagation();
            controller.back();
          }}
        >
          <span aria-hidden="true">←</span> Back
        </button>
      )}

      {hint && (
        <div className="click-hint" aria-hidden="true">
          <span>{hint}</span>
          <span className="click-hint-arrow" aria-hidden="true">
            →
          </span>
        </div>
      )}
    </div>
  );
}
