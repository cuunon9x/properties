import { useEffect } from 'react';
import { motion, useAnimationControls, useMotionValue, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
  CUT_AT,
  FLIGHT_EASE,
  OPACITY_INCOMING,
  OPACITY_INCOMING_SAME,
  OPACITY_OUTGOING,
  OPACITY_OUTGOING_SAME,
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
  legMs: number;
  samePhoto: boolean;
  onNavigate: (id: string) => void;
}

/**
 * One room's OVERLAY: scrim + copy. The photo is NOT here — there
 * is a single photo element at the stage level (see Flight), whose
 * source flips discretely at the cut. This layer only dissolves
 * the tint and the text, so it can never show a second photo.
 * (Previously each layer held its own photo and the hand-off faded
 * the two layers' opacities over ~14ms; Motion interpolated that
 * window and screenshots caught both photos overlapping — a
 * double-exposure, worse on same-photo legs where the same photo
 * sat at two different scales. The photo is out of the layers now.)
 *
 * Overlay hand-off: a photo change hard-cuts the overlay at the
 * midpoint, in step with the photo's source swap; a same-photo leg
 * crossfades the overlay with no dip. Idle layers are transparent
 * and hidden, but mounted.
 */
function FlightLayer({ scene, mode, legMs, samePhoto, onNavigate }: LayerProps) {
  const isChapter = scene.kind === 'chapter';
  const dur = legMs / 1000;

  // The overlay. Photo-change legs hard-cut it at the midpoint (in
  // step with the photo's source swap); same-photo legs crossfade
  // it with no dip. Idle layers are transparent and hidden, but
  // mounted.
  const incomingKeyframes = samePhoto ? OPACITY_INCOMING_SAME : OPACITY_INCOMING;
  const outgoingKeyframes = samePhoto ? OPACITY_OUTGOING_SAME : OPACITY_OUTGOING;
  const layerOpacity: number | number[] =
    mode === 'landed'
      ? 1
      : mode === 'incoming'
        ? incomingKeyframes.values
        : mode === 'outgoing'
          ? outgoingKeyframes.values
          : 0;
  const layerTransition: Transition =
    mode === 'landed'
      ? { duration: 0.9, ease: 'easeOut' }
      : mode === 'idle'
        ? { duration: 0 }
        : {
            duration: dur,
            times: mode === 'incoming' ? incomingKeyframes.times : outgoingKeyframes.times,
            ease: mode === 'incoming' ? 'easeOut' : 'easeIn',
          };

  // Copy: the room's headline rises in late, once the room is
  // mostly there; a chapter line is the focus, so it comes in just
  // after the swap (the zoom-cut makes the layer visible at the
  // midpoint). Outgoing copy gets out of the way fast. Idle copy stays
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
        zIndex: mode === 'outgoing' ? 1 : mode === 'idle' ? 0 : 2,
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
    decoded up front and the single visible photo's source swap at
    the cut is instant. (The living-room photo is shared by its
    chapter and the room, so there are 6 unique photos for 7 scenes.) */
const UNIQUE_PHOTOS: string[] = [...new Set(SCENES.map((s) => s.img))];

/**
 * The locked, click-driven camera flight.
 * One fixed full-screen stage, no scrolling: clicking the stage (or
 * a key) flies the camera into the next room. The flight is a timed
 * Motion animation driven by a state machine (see lib/flight.ts);
 * chapter lines are doorway beats inside the flight into a room,
 * and the reserve panel is the final stop.
 *
 * The photo is a SINGLE element at the stage level (one <img>).
 * The flight zooms it in, and at the midpoint its source flips
 * discretely to the next room (a state change — the `cut` action —
 * not an opacity fade), then it settles. There is never a second
 * photo element, so two photos can never overlap: the midpoint
 * double-exposure is impossible by construction. Every room's photo
 * is preloaded and decoded up front (see the preload strip below),
 * so the source swap is instant and a click never waits on a fresh
 * image. No photo scale ever drops below 1 while visible, and the
 * photo is oversized 2% in CSS, so the viewport is always covered.
 * Taps cannot flash a tap highlight (see index.css).
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const { current, incoming, outgoing, flying, legMs, zoomCut, photo } = controller;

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

  // The single visible photo. Its source is driven by the state
  // machine's `photo` field (flipped by the cut timer at the
  // midpoint of the leg). The zoom is driven IMPERATIVELY by
  // animation controls and restarted at the start of EVERY leg —
  // keyed on the leg (`incoming`), never on `photo` — so the zoom
  // runs continuously through the cut and restarts cleanly at a
  // leg boundary.
  //
  // Why imperative: the zoom used to be declarative `animate` /
  // `transition` props memoised on [flying, samePhoto, zoomCut].
  // For a two-leg flight whose legs are both photo changes with
  // the same peak (living → suite: hallway, then suite), those
  // values were referentially identical across the leg boundary,
  // so Motion did not restart the zoom — the room leg ran with
  // the scale stalled at 1 and the source swap at its cut
  // happened with no zoom masking, so the photo just jumped.
  // (The pool → living flight was unaffected: its second leg is
  // same-photo, so the keyframes changed and the zoom restarted.)
  // Restarting the zoom explicitly per leg makes every leg's
  // zoom deterministic, on desktop and on a phone alike.
  const photoSrc = asset(SCENES[photo].img);
  const scaleMV = useMotionValue(1);
  const photoControls = useAnimationControls();
  useEffect(() => {
    if (!flying) {
      // Landed: settle gently to scale 1.
      photoControls.start({ scale: 1 }, { duration: 0.8, ease: 'easeOut' });
      return;
    }
    const dur = legMs / 1000;
    // Start from the CURRENT scale, not from 1: at a leg
    // boundary the previous leg's zoom has settled to 1, but if
    // the timers ever drift the scale may not be exactly 1 —
    // starting from the live value keeps the motion continuous
    // with no snap.
    const from = scaleMV.get();
    if (samePhoto) {
      photoControls.start(
        { scale: [from, ZOOM_SAME_PHOTO] },
        { duration: dur, times: [0, 1], ease: FLIGHT_EASE },
      );
    } else {
      photoControls.start(
        { scale: [from, zoomCut, 1] },
        { duration: dur, times: [0, CUT_AT, 1], ease: FLIGHT_EASE },
      );
    }
    // The zoom restarts when the LEG changes (`incoming`) or the
    // flight starts/lands (`flying`) — never at the cut, which
    // only flips `photo` (the source). So the zoom runs through
    // the cut untouched.
  }, [flying, incoming, samePhoto, zoomCut, legMs, photoControls, scaleMV]);

  // Decode every room photo up front, so a click never waits on a
  // fresh image mount or decode. (The images are in the DOM — the
  // visible photo plus the preload strip below — decode() just makes
  // sure the bitmaps are ready.)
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
  // source swap at the cut (half a leg later) never waits on a
  // decode. The images are already decoded on mount; this is a
  // cheap re-decode (the URL is cached) that covers a bitmap
  // evicted under memory pressure on a phone — if the next image
  // were not decoded when the source flips, the photo would
  // paint blank for a frame and the view would jump.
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
      {/* The single visible photo — one element, one <img>. Its
          scale is driven by `photoControls` (see above) and bound
          to `scaleMV`, so the zoom is restarted explicitly per
          leg and runs continuously through the source swap. */}
      <motion.div
        className="photo"
        initial={{ scale: 1 }}
        animate={photoControls}
        style={{ scale: scaleMV, willChange: 'transform' }}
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
          samePhoto={samePhoto}
          onNavigate={controller.goToScene}
        />
      ))}

      {/* Preload every unique room photo up front (hidden), so the
          single photo's source swap at the cut is instant. */}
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
