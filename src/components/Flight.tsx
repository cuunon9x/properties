import { useEffect, useRef } from 'react';
import { motion, useAnimationControls, useMotionValue, type Transition } from 'motion/react';
import { asset } from '../lib/assets';
import {
  CHAPTER_COPY_AT,
  CUT_AT,
  decodePhoto,
  DISSOLVE_MS,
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
 * cut and not a long crossfade:
 *   - FLY IN: the photo zooms in DEEP (scale 1 → ~2.2 on
 *     desktop, 1.5 on a phone), as if the drone is flying toward
 *     and into the building.
 *   - PASS THROUGH: at the peak (the leg's midpoint) the next
 *     room DISSOLVES in over the current one (~280ms): a second
 *     photo layer fades in while both keep zooming, then the base
 *     photo flips to the new room and the dissolve layer unmounts.
 *     At deep zoom on desktop the image is abstract detail, so
 *     the dissolve is barely noticeable — it still reads as
 *     passing through the glass/wall. On a phone the peak is only
 *     1.5x, so the image is still recognisable at the peak and a
 *     hard src flip read as a visible cut ('vẫn loạn' on the
 *     user's iPhone even with the gentler zoom and slower legs);
 *     the short dissolve is what makes the content change smooth
 *     there. Outside the dissolve window there is a single photo,
 *     so no double-exposure can linger — and the dissolve is
 *     short on purpose, never the long crossfade that flickered.
 *   - REVEAL: the next room's photo starts at the same deep zoom
 *     and zooms OUT to scale 1, revealing the full room — as if
 *     the drone has entered and the camera settles to show the
 *     whole living room / suite.
 *
 * The zoom is driven IMPERATIVELY by animation controls and
 * restarted explicitly at the start of EVERY leg — keyed on the
 * leg (`incoming`), never on `photo` — so the zoom runs
 * continuously through the cut and restarts cleanly at a leg
 * boundary, and so it provably runs at all. (Why imperative: the
 * zoom used to be declarative `animate` / `transition` props on
 * a remounting element, with a per-segment `ease` array in the
 * transition. On the user's laptop Chrome the scale NEVER rendered
 * — the photo was never caught above 1.2x across ~7 mid-flight
 * samples, so the midpoint swap was an unmasked hard cut, the
 * 'chập chờn loạn xạ'. The same declarative props DO drive the
 * scale in jsdom, and the overlay (declarative, stable key, single
 * string ease) DOES animate in a real browser, and the -VERSE
 * flights (imperative `animate()`, single ease) DO fly — so the
 * failure is specific to the remount + declarative keyframe path
 * with a nested ease array, which real Chrome's WAAPI path does
 * not apply. The imperative `start()` calls below each pass a
 * SINGLE ease (never a nested array), exactly like -VERSE, and
 * are triggered explicitly per leg, so the zoom does not depend
 * on declarative prop changes that may not fire.)
 *
 * Two phases, one `start()` call each (each with a single ease):
 *   - Phase 1, at leg start: fly in deep, `[from, peak]` over the
 *     first half of the leg, with the fly-in ease. `from` is the
 *     LIVE scale (`scaleMV.get()`), so a leg boundary never snaps.
 *   - Phase 2, when the dissolve starts (the incoming shot begins
 *     fading in at the deep-zoom peak): reveal, `[live, 1]` over
 *     the second half, with the reveal ease. It starts from the
 *     live scale, so a dissolve delayed by a decode never snaps
 *     either. The base photo flips to the incoming shot 280ms
 *     later (the cut), but the zoom is driven by the shared scale
 *     motion value, so the flip cannot restart or disturb it.
 * A same-photo leg (chapter → its room) has no dissolve and no
 * reveal: it only drifts a little further in, in one call.
 *
 * The photo element is STABLE (no `key` — it never remounts), so
 * the imperative animation is never reset by a re-render. The
 * source flips (the `cut` action) only change the <img> src, which
 * cannot restart or cancel the scale animation. The dissolve layer
 * is a second photo element, but it shares the same scale motion
 * value, so it zooms identically to the base.
 *
 * The midpoint dissolve is gated on the incoming photo being
 * decoded (see lib/flight.ts): it never starts while the photo is
 * still pending, so the stage never shows a black frame. Every
 * room's photo is decoded up front (see the preload below), and
 * the incoming photo is decoded again when its leg starts, so the
 * reveal never waits on a decode and never shows a blank. No photo
 * scale ever drops below 1 while visible, and the photos are
 * oversized 2% in CSS, so the viewport is always covered. Taps
 * cannot flash a tap highlight (see index.css).
 */
export default function Flight({ controller }: { controller: FlightController }) {
  const { current, incoming, outgoing, flying, legMs, scaleKeyframes, photo, dissolve } =
    controller;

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
  // the leg). The zoom is driven IMPERATIVELY by animation controls
  // and restarted at the start of EVERY leg — keyed on the leg
  // (`incoming`), never on `photo` — so the zoom runs continuously
  // through the cut and restarts cleanly at a leg boundary, and so
  // it provably runs at all (see the header comment for why the
  // declarative form did not render in a real Chrome).
  const photoSrc = asset(SCENES[photo].img);
  const samePhoto =
    flying && outgoing !== null && SCENES[incoming].img === SCENES[outgoing].img;
  const scaleMV = useMotionValue(1);
  const photoControls = useAnimationControls();

  // Phase 1 — fly in (or drift). Restarted explicitly at the start
  // of EVERY leg. Each `start()` passes a SINGLE ease (never a
  // nested ease array): the fly-in ease for a photo-change leg, the
  // drift ease for a same-photo leg. Starts from the LIVE scale, so
  // a leg boundary never snaps even if the timers drift.
  // When landed, settle gently to scale 1.
  useEffect(() => {
    if (!flying) {
      photoControls.start({ scale: 1 }, { duration: 0.8, ease: 'easeOut' });
      return;
    }
    const dur = legMs / 1000;
    const from = scaleMV.get();
    const peak = scaleKeyframes.values[1];
    if (samePhoto) {
      photoControls.start(
        { scale: [from, peak] },
        { duration: dur, ease: scaleKeyframes.eases[0] },
      );
    } else {
      photoControls.start(
        { scale: [from, peak] },
        { duration: dur * CUT_AT, ease: scaleKeyframes.eases[0] },
      );
    }
    // The zoom restarts when the LEG changes (`incoming`) or the
    // flight starts/lands (`flying`) — never at the cut, which
    // only flips `photo` (the source). So the zoom runs through
    // the cut untouched.
  }, [flying, incoming, samePhoto, legMs, scaleKeyframes, photoControls, scaleMV]);

  // Phase 2 — reveal. When the dissolve starts (the incoming shot
  // begins fading in at the deep-zoom peak), zoom out to reveal
  // the room. Starts from the LIVE scale, so a dissolve delayed by
  // a decode never snaps. The base photo flips to the incoming
  // shot 280ms later (the cut), but the zoom is driven by the
  // shared scale motion value, so the flip cannot restart or
  // disturb it. A same-photo leg has no dissolve, so there is no
  // Phase 2 for it.
  const prevDissolveRef = useRef(dissolve);
  useEffect(() => {
    const prev = prevDissolveRef.current;
    prevDissolveRef.current = dissolve;
    if (!flying || samePhoto) return;
    if (dissolve !== null && dissolve === incoming && prev !== dissolve) {
      const dur = legMs / 1000;
      photoControls.start(
        { scale: [scaleMV.get(), 1] },
        { duration: dur * (1 - CUT_AT), ease: scaleKeyframes.eases[1] },
      );
    }
  }, [dissolve, flying, incoming, samePhoto, legMs, scaleKeyframes, photoControls, scaleMV]);

  // The dissolve fade-in. When the dissolve layer mounts (the
  // incoming shot at the pass-through), fade it in over the base
  // photo over DISSOLVE_MS. Driven IMPERATIVELY, like the zoom:
  // an explicit start() with a single ease, so it provably runs
  // (the declarative scale keyframes once failed to render in a
  // real Chrome). The layer starts at opacity 0 (initial), so if
  // the fade somehow never ran, the stage would simply fall back
  // to the old behaviour — the base flipping at the cut — never a
  // blank. Both photo layers share the scale motion value, so
  // they zoom identically through the dissolve.
  const dissolveControls = useAnimationControls();
  useEffect(() => {
    if (dissolve === null) return;
    dissolveControls.start(
      { opacity: 1 },
      { duration: DISSOLVE_MS / 1000, ease: 'linear' },
    );
  }, [dissolve, dissolveControls]);

  // Decode every room photo up front, so a click never waits on a
  // fresh decode and the midpoint swap never shows a black frame.
  // (The images are in the DOM — the visible photo plus the preload
  // strip below — decodePhoto() makes sure the bitmaps are ready.
  // The leg driver in lib/flight.ts decodes the incoming photo
  // again when its leg starts, so the swap is gated on it.)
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
          `key`, so it never remounts and the imperative zoom is
          never reset by a re-render. The source flips to the next
          room at the cut (after the dissolve), and the scale
          animation runs through that flip untouched, because it
          is driven by `photoControls` (see above), not by
          declarative props. Fully opaque at all times. */}
      <motion.div
        className="photo"
        animate={photoControls}
        style={{ scale: scaleMV, willChange: 'transform' }}
        aria-hidden="true"
      >
        <img className="photo-img" src={photoSrc} alt="" />
      </motion.div>

      {/* The dissolve layer — the incoming room fading in over the
          base photo at the pass-through. Mounted only while the
          dissolve runs (~280ms). It shares the base photo's scale
          motion value, so both photos zoom identically, and its
          opacity animates 0 → 1 (see above). It paints above the
          base because it comes later in the DOM (both z-index 0),
          and below the overlay layers (z-index 1/3). When the
          dissolve completes the base flips to this same shot and
          this layer unmounts — no visual change, because the base
          then shows the same image at the same scale. */}
      {dissolve !== null && (
        <motion.div
          className="photo photo-dissolve"
          animate={dissolveControls}
          initial={{ opacity: 0 }}
          style={{ scale: scaleMV, willChange: 'transform, opacity' }}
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
