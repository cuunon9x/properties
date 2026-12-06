import { motion, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
  FLIGHT_EASE,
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

type LayerMode = 'landed' | 'incoming' | 'outgoing';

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
 * animation, never scroll-linked. The outgoing photo pushes in (or
 * pulls out on the way back) and only fades out late in its leg,
 * while the incoming photo settles in from a slight zoom and fades
 * in late — the overlap is a brief ~300ms hand-off, never a long
 * muddy 50/50 dissolve, and there is no blur filter, so the flight
 * stays crisp. A leg that follows a shot of the same photo
 * (chapter → its room) does not restart the zoom.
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

  // The layer itself: holds, then hands off. Incoming fades in late
  // (0.6–0.9 of the leg), outgoing fades out late (0.55–0.8).
  const layerOpacity: number | number[] =
    mode === 'landed' ? 1 : mode === 'incoming' ? [0, 0, 1] : [1, 1, 0];
  const layerTransition: Transition =
    mode === 'landed'
      ? { duration: 0.9, ease: 'easeOut' }
      : {
          duration: dur,
          times: mode === 'incoming' ? [0, 0.6, 0.9] : [0, 0.55, 0.8],
          ease: mode === 'incoming' ? 'easeOut' : 'easeIn',
        };

  // The photo: forward pushes in, back pulls out.
  const photoInitial =
    mode === 'incoming' ? (samePhoto ? 1 : direction === 'forward' ? zoomIn : ZOOM_BACK_IN) : 1;
  const photoScale =
    mode === 'outgoing'
      ? direction === 'forward'
        ? zoomOut
        : ZOOM_BACK_OUT
      : mode === 'incoming'
        ? samePhoto
          ? ZOOM_SAME_PHOTO
          : 1
        : 1;
  const photoTransition: Transition =
    mode === 'landed'
      ? { duration: 0.8, ease: 'easeOut' }
      : { duration: dur, ease: FLIGHT_EASE };

  // Copy: the room's headline rises in late, once the room is
  // mostly there; a chapter line is the focus, so it comes in
  // early. Outgoing copy gets out of the way fast.
  const copyInitial = { opacity: 0, y: isChapter ? 20 : 28 };
  const copyAnimate = mode === 'outgoing' ? { opacity: 0, y: -16 } : { opacity: 1, y: 0 };
  const copyTransition: Transition =
    mode === 'outgoing'
      ? { duration: 0.3, ease: 'easeIn' }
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
      : {
          delay: mode === 'incoming' ? 0.7 * dur : 0.25,
          duration: 0.5,
          ease: 'easeOut',
        };

  return (
    <motion.div
      className={`flight-layer scene-${scene.kind}`}
      data-scene={scene.id}
      initial={{ opacity: 0 }}
      animate={{ opacity: layerOpacity }}
      transition={layerTransition}
      style={{ zIndex: mode === 'outgoing' ? 1 : 2 }}
      aria-label={scene.kind === 'hero' ? 'SARAB' : scene.title}
    >
      <motion.div
        className="photo"
        initial={{ scale: photoInitial }}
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
            animate={{ opacity: mode === 'outgoing' ? 0 : 1 }}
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
            animate={mode === 'outgoing' ? { y: '0%', opacity: 0 } : { y: '0%', opacity: 1 }}
            transition={
              mode === 'incoming'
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
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const { current, incoming, outgoing, flying, direction, legMs, zoomIn, zoomOut } = controller;

  const layers: { index: number; mode: LayerMode }[] = [];
  if (flying) {
    if (outgoing !== null) layers.push({ index: outgoing, mode: 'outgoing' });
    layers.push({ index: incoming, mode: 'incoming' });
  } else {
    layers.push({ index: current, mode: 'landed' });
  }
  const samePhoto =
    flying && outgoing !== null && SCENES[incoming].img === SCENES[outgoing].img;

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
