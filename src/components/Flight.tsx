import { useEffect, useMemo } from 'react';
import { motion, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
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
  // pass-through, as the reveal settles; a chapter line is the
  // focus, so it comes in as the camera passes through. Outgoing
  // copy gets out of the way fast. Idle copy stays hidden, so it
  // is not already visible when the layer fades in.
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
            delay: mode === 'incoming' ? (isChapter ? 0.55 : 0.7) * dur : 0.25,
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
    and the room, so there are 6 unique photos for 7 scenes.) */
const UNIQUE_PHOTOS: string[] = [...new Set(SCENES.map((s) => s.img))];

/**
 * The locked, click-driven camera flight.
 * One fixed full-screen stage, no scrolling: clicking the stage (or
 * a key) flies the camera into the next room like a DRONE. The
 * flight is a timed Motion animation driven by a state machine
 * (see lib/flight.ts); chapter lines are pass-through beats inside
 * the flight into a room, and the reserve panel is the final stop.
 *
 * The hand-off is a DRONE fly-in, pass through, reveal — not a
 * cut and not a crossfade:
 *   - FLY IN: the single photo zooms in DEEP (scale 1 → ~2.2),
 *     as if the drone is flying toward and into the building.
 *   - PASS THROUGH: at the peak (the leg's midpoint) the photo's
 *     source flips to the next room. At deep zoom the image is
 *     abstract detail, so the content change is masked — it reads
 *     as passing through the glass/wall, not as a cut. There is
 *     only ever ONE photo element, so a double-exposure is
 *     impossible by construction, and there is no opacity
 *     crossfade (which flickered).
 *   - REVEAL: the next room's photo starts at the same deep zoom
 *     and zooms OUT to scale 1, revealing the full room — as if
 *     the drone has entered and the camera settles to show the
 *     whole living room / suite.
 *   - The photo element is keyed by the leg's shot, so it
 *     remounts (fresh, scale 1) at every leg boundary and the
 *     zoom restarts cleanly — even when two legs in a row change
 *     the photo with the same peak (living → suite: hallway, then
 *     suite). The scale keyframes are memoised on the leg — never
 *     on the photo — so the re-render that flips the source at
 *     the peak cannot restart the zoom.
 * Every room's photo is preloaded and decoded up front (see the
 * preload strip below), and the incoming photo is decoded again
 * when its leg starts, so the reveal never waits on a decode and
 * never shows a blank. No photo scale ever drops below 1 while
 * visible, and the photos are oversized 2% in CSS, so the
 * viewport is always covered. Taps cannot flash a tap highlight
 * (see index.css).
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const { current, incoming, outgoing, flying, legMs, scaleKeyframes, photo } = controller;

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

  // The single photo: the room the camera is in (or flying into).
  // Keyed by the leg's shot, so it remounts (fresh, scale 1) at
  // every leg boundary and the zoom restarts cleanly. The scale
  // keyframes are memoised on the leg — never on the photo — so
  // the re-render that flips the source at the peak cannot restart
  // the zoom. When landed it settles gently to scale 1.
  const photoSrc = asset(SCENES[photo].img);
  const scaleAnimate = flying ? scaleKeyframes.values : 1;
  const scaleTransition: Transition = useMemo<Transition>(() => {
    if (!flying) return { duration: 0.8, ease: 'easeOut' };
    return {
      duration: legMs / 1000,
      times: scaleKeyframes.times,
      ease: scaleKeyframes.eases,
    };
  }, [flying, legMs, scaleKeyframes]);

  // Decode every room photo up front, so a click never waits on a
  // fresh image mount or decode. (The images are in the DOM — the
  // visible photos plus the preload strip below — decode() just
  // makes sure the bitmaps are ready.)
  useEffect(() => {
    const imgs = Array.from(document.querySelectorAll('#flight img'));
    for (const img of imgs) {
      const el = img as HTMLImageElement;
      if (typeof el.decode === 'function') {
        el.decode().catch(() => {});
      }
    }
  }, []);

  // Decode the incoming room's photo when a leg starts, so the
  // reveal (which zooms out from the deep-zoom peak) never shows
  // a blank. The images are already decoded on mount; this is a
  // cheap re-decode (the URL is cached) that covers a bitmap
  // evicted under memory pressure on a phone — if the next image
  // were not decoded when the source flips at the peak, the
  // reveal would paint blank for a frame and the view would jump.
  useEffect(() => {
    if (!flying) return;
    const img = new Image();
    img.src = asset(SCENES[incoming].img);
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {});
    }
  }, [flying, incoming]);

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
      {/* The single photo — the room the camera is in. Keyed by
          the leg's shot so it remounts at every leg boundary; the
          source flips to the next room at the deep-zoom peak
          (the leg's midpoint), and the scale animation runs
          through that flip untouched. Fully opaque at all times:
          no opacity animation, so two photos can never blend. */}
      <motion.div
        key={incoming}
        className="photo"
        initial={{ scale: 1 }}
        animate={{ scale: scaleAnimate }}
        transition={scaleTransition}
        style={{ willChange: 'transform' }}
        aria-hidden="true"
      >
        <img className="photo-img" src={photoSrc} alt="" />
      </motion.div>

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
