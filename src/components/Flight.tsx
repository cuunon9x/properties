import { useEffect, useRef } from 'react';
import { motion, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
  CHAPTER_COPY_AT,
  decodePhoto,
  FLIGHT_EASE,
  LEG_VIDEOS,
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
 * One room's OVERLAY: scrim + copy. The photo and the video are NOT
 * here — the stage holds a single static photo and, during a flight,
 * the leg's video clip on top of it. This layer only dissolves the
 * tint and the text, so it can never show a second photo or blend
 * two photos.
 *
 * Overlay hand-off: a no-dip crossfade on every leg — the incoming
 * overlay is fully opaque before the outgoing leaves, so the frame
 * never dims. The overlay sits above the photo and the video
 * (z-index 3 for the incoming/landed layer, so the new text is
 * legible over the new room; the outgoing overlay sits at
 * z-index 1).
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

  // Copy: the room's headline rises in late, after the video's
  // crossfade, as the destination is revealed. A chapter line is
  // the focus, but it fades in AFTER the video's crossfade
  // (CHAPTER_COPY_AT, 0.65 of the 3.0s clip — the crossfade runs
  // 1.5–2.0s) — never at the start of the clip — so the text fade
  // does not compete with the room change. Outgoing copy gets out
  // of the way fast. Idle copy stays hidden, so it is not already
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
        // The overlays sit above the photo and the video (z-index
        // 0): the outgoing overlay at 1, the incoming/landed
        // overlay at 3, so the new text stays legible over the new
        // room.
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
 * The locked, click-driven camera flight — now a VIDEO flight
 * (2026-12-07). One fixed full-screen stage, no scrolling:
 * clicking the stage (or a key) flies the camera into the next
 * room like a DRONE. Chapter lines are pass-through beats shown
 * during the flight into a room, and the reserve panel is the
 * final stop.
 *
 * WHY VIDEO: every transform-based version failed on the user's
 * iPhone — 2D zoom, dissolve, light images, direct animate(),
 * hallway removal, and a real 3D perspective flight all read as
 * 'loạn xạ' / 'tệ hại' there, while rendering correctly on
 * desktop. Moving a flat photo with a realtime transform asks the
 * phone GPU to re-sample a large bitmap every frame, and on this
 * iPhone that stutters and jumps. A pre-rendered video is decoded
 * by hardware and composited as a stream — the motion is baked
 * into the frames, so playback is smooth by construction. There
 * is NO realtime transform on a photo anywhere in this version:
 * the base photo is a static <img>, and the motion is entirely
 * inside the video clip.
 *
 * HOW A LEG RUNS: one click runs one self-contained async
 * sequence (see `runPlan` in lib/flight.ts). It dispatches `start`
 * — the destination still flips in underneath and the leg's clip
 * mounts and plays on top — waits the clip's full 3.0s, then
 * dispatches `land` and the clip unmounts, revealing the still.
 * The clip's last frame IS the destination photo at rest, so the
 * reveal has no visible jump. The timer is the source of truth,
 * not the video's `ended` event: if a clip is slow to buffer or
 * fails, the flight still lands on time and the still is already
 * there. Back and nav jumps have no clip (the clips are
 * forward-only) and crossfade to the destination still over
 * 400ms instead.
 *
 * The video element is keyed by its clip, so every leg gets a
 * fresh element that starts at 0 and autoplays (muted + playsInline,
 * so autoplay is allowed). An effect also calls play() explicitly
 * — belt and braces for browsers that need it — guarded so a
 * missing media implementation (jsdom) cannot throw. The base
 * photo never moves, never remounts, and never has a transform:
 * it is a plain <div> + <img>, so there is nothing left to stutter.
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const { current, incoming, outgoing, flying, legMs, photo, video } = controller;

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

  // The single static photo. Its source is driven by the state
  // machine's `photo` field: it flips to the destination the
  // moment a flight starts, so the destination still is already
  // underneath the video while the clip plays. It has NO transform
  // and never moves — the motion is entirely inside the video.
  // Fully opaque at all times.
  const photoSrc = asset(SCENES[photo].img);

  // Decode every room photo up front, so a click never waits on a
  // fresh decode and the destination still is ready the moment the
  // clip ends.
  useEffect(() => {
    for (const file of UNIQUE_PHOTOS) {
      decodePhoto(asset(file));
    }
  }, []);

  // Play the leg's clip as soon as it mounts. Muted + playsInline +
  // autoPlay is the standard autoplay pattern; the explicit play()
  // is belt and braces for browsers that need it. Guarded: in
  // jsdom there is no media implementation, so play() is a no-op
  // and the timer still drives the flight.
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !video) return;
    try {
      const p = v.play() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // No media (jsdom) — the timer still drives the flight.
    }
  }, [video]);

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
      {/* The base photo — the room the camera is in. STATIC: a plain
          <div> + <img>, no transform, no motion values, never
          remounts. The source flips to the destination the moment
          a flight starts (see lib/flight.ts), so the destination
          still is already underneath the video while the clip
          plays — when the clip ends and unmounts, the still is
          revealed with no jump, because the clip's last frame IS
          this photo at rest. Fully opaque at all times. */}
      <div className="photo" aria-hidden="true">
        <img className="photo-img" src={photoSrc} alt="" />
      </div>

      {/* The leg's video clip — the flight itself. Mounted only
          while a video flight runs. Keyed by its clip, so every leg
          gets a fresh element that starts at 0 and autoplays.
          It paints above the base photo (same z-index 0, later in
          the DOM) and below the overlay layers (z-index 1/3).
          Muted + playsInline + autoPlay, so it plays without a
          user gesture in the click handler's wake. When the flight
          lands it unmounts and the destination still shows. */}
      {video && (
        <video
          key={video}
          ref={videoRef}
          className="flight-video"
          src={asset(video)}
          muted
          playsInline
          preload="auto"
          autoPlay
          aria-hidden="true"
        />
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

      {/* Preload every leg clip up front (hidden, no autoplay), so
          a click never waits on a download — the clip is already
          buffered and starts instantly. Four clips, ~2.4MB total. */}
      <div className="video-preload" aria-hidden="true">
        {LEG_VIDEOS.map((file) => (
          <video key={file} src={asset(file)} preload="auto" muted playsInline />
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
