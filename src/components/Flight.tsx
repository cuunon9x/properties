import { useEffect } from 'react';
import { motion, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
  FLIGHT_EASE,
  OPACITY_INCOMING,
  OPACITY_OUTGOING,
  ZOOM_BACK_IN,
  ZOOM_BACK_OUT,
  ZOOM_SAME_PHOTO,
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
  direction: 'forward' | 'back';
  legMs: number;
  samePhoto: boolean;
  zoomIn: number;
  zoomOut: number;
  onNavigate: (id: string) => void;
}

/**
 * One room in the flight: photo + scrim + copy. A timed Motion
 * animation, never scroll-linked.
 *
 * Flicker-free hand-off (the fix for the click flicker):
 * - The incoming layer fades in FIRST (0.25–0.6 of the leg) while
 *   the outgoing is still fully opaque underneath, and only then
 *   does the outgoing fade out (0.6–0.9) behind the already-opaque
 *   incoming. At every moment at least one layer is fully opaque,
 *   so the combined coverage is always 1 and the dark stage can
 *   never show through — no dimming pulse mid-flight. (The old
 *   keyframes faded the incoming in 0.6–0.9 while the outgoing
 *   faded out 0.55–0.8, so both were partly transparent at once
 *   and the coverage dipped to ~0.8.)
 * - Every room's layer stays mounted for the whole visit (idle
 *   layers are opacity 0 + visibility hidden), so a click never
 *   mounts a fresh <img> — all photos are fetched and decoded up
 *   front. The photo scale is keyframed, not `initial`, because an
 *   already-mounted layer does not re-apply `initial`; the jump to
 *   the first keyframe is invisible because the layer is still at
 *   opacity 0 when the flight starts.
 * - No photo scale ever drops below 1 while visible (back flights
 *   settle gently from 1.06 instead of shrinking to 0.9), and the
 *   photo is oversized 2% in CSS, so the viewport is always covered.
 */
function FlightLayer({
  scene,
  mode,
  direction,
  legMs,
  samePhoto,
  zoomIn,
  zoomOut,
  onNavigate,
}: LayerProps) {
  const isChapter = scene.kind === 'chapter';
  const dur = legMs / 1000;

  // The layer itself: holds, then hands off. Incoming fades in
  // early (0.25–0.6), outgoing fades out late (0.6–0.9) behind it.
  // Idle layers are transparent and hidden, but mounted.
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

  // The photo: forward pushes in, back settles gently. Keyframed so
  // the start scale is explicit (see the comment above); never below 1.
  const photoScale: number | number[] =
    mode === 'outgoing'
      ? [1, direction === 'forward' ? zoomOut : ZOOM_BACK_OUT]
      : mode === 'incoming'
        ? samePhoto
          ? [1, ZOOM_SAME_PHOTO]
          : [direction === 'forward' ? zoomIn : ZOOM_BACK_IN, 1]
        : 1;
  const photoTransition: Transition =
    mode === 'landed'
      ? { duration: 0.8, ease: 'easeOut' }
      : mode === 'idle'
        ? { duration: 0 }
        : { duration: dur, ease: FLIGHT_EASE };

  // Copy: the room's headline rises in late, once the room is
  // mostly there; a chapter line is the focus, so it comes in
  // early. Outgoing copy gets out of the way fast. Idle copy stays
  // hidden, so it is not already visible when the layer fades in.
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
            delay: mode === 'incoming' ? (isChapter ? 0.2 : 0.7) * dur : 0.25,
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
        zIndex: mode === 'outgoing' ? 1 : mode === 'idle' ? 0 : 2,
        visibility: mode === 'idle' ? 'hidden' : 'visible',
      }}
      aria-label={scene.kind === 'hero' ? 'SARAB' : scene.title}
    >
      <motion.div
        className="photo"
        initial={{ scale: 1 }}
        animate={{ scale: photoScale }}
        transition={photoTransition}
        aria-hidden="true"
      >
        <img className="photo-img" src={asset(scene.img)} alt="" />
      </motion.div>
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

/**
 * The locked, click-driven camera flight.
 * One fixed full-screen stage, no scrolling: clicking the stage (or
 * a key) flies the camera into the next room. The flight is a timed
 * Motion animation driven by a state machine (see lib/flight.ts);
 * chapter lines are doorway beats inside the flight into a room,
 * and the reserve panel is the final stop.
 *
 * Every room stays mounted for the whole visit (idle layers are
 * opacity 0 + visibility hidden), so a click never mounts a fresh
 * <img> — all photos are fetched and decoded up front, and the
 * flight cannot flicker on a first paint.
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const { current, incoming, outgoing, flying, direction, legMs, zoomIn, zoomOut } = controller;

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
  const samePhoto =
    flying && outgoing !== null && SCENES[incoming].img === SCENES[outgoing].img;

  // Decode every room photo up front, so a click never waits on a
  // fresh image mount or decode. (The images are already in the DOM;
  // decode() just makes sure the bitmaps are ready.)
  useEffect(() => {
    const imgs = Array.from(document.querySelectorAll('#flight img'));
    for (const img of imgs) {
      const el = img as HTMLImageElement;
      if (typeof el.decode === 'function') {
        el.decode().catch(() => {});
      }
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
      {layers.map(({ index, mode }) => (
        <FlightLayer
          key={SCENES[index].id}
          scene={SCENES[index]}
          mode={mode}
          direction={direction}
          legMs={legMs}
          samePhoto={samePhoto}
          zoomIn={zoomIn}
          zoomOut={zoomOut}
          onNavigate={controller.goToScene}
        />
      ))}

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
