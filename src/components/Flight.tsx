import { useRef } from 'react';
import { motion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { asset } from '../lib/assets';
import {
  ZOOM_DESKTOP,
  ZOOM_MOBILE,
  copyOpacityKeyframes,
  copyYKeyframes,
  layerOpacityKeyframes,
  panelKeyframes,
  photoScaleKeyframes,
  scrollToScene,
  useIsMobile,
  usePrefersReducedMotion,
} from '../lib/flight';
import { RESERVE_SPECS, reserveHref, SCENES, type Scene } from '../data/scenes';

const SCRIM: Record<Scene['kind'], string> = {
  hero: 'scrim-hero',
  photo: 'scrim-photo',
  chapter: 'scrim-chapter',
  closing: 'scrim-closing',
};

/**
 * One room in the flight: photo + scrim + copy, all driven by the
 * shared scroll progress. The photo zooms in across its segment while
 * the layer crossfades with its neighbours, so the next room emerges
 * from within the current one as the camera flies forward.
 */
function FlightLayer({
  scene,
  index,
  progress,
  zoomMax,
  rise,
}: {
  scene: Scene;
  index: number;
  progress: MotionValue<number>;
  zoomMax: number;
  rise: number;
}) {
  const total = SCENES.length;
  const op = layerOpacityKeyframes(index, total);
  const opacity = useTransform(progress, op.positions, op.values);
  // Only the visible layer(s) take pointer events — an invisible
  // layer stacked on top must not swallow clicks meant for the room below.
  const pointerEvents = useTransform(opacity, (o) => (o > 0.01 ? 'auto' : 'none'));
  const sc = photoScaleKeyframes(index, total, zoomMax);
  const scale = useTransform(progress, sc.positions, sc.values);
  const co = copyOpacityKeyframes(index, total);
  const copyOpacity = useTransform(progress, co.positions, co.values);
  const cy = copyYKeyframes(index, total, rise);
  const copyY = useTransform(progress, cy.positions, cy.values);
  const pk = panelKeyframes();
  const panelOpacity = useTransform(progress, pk.opacity.positions, pk.opacity.values);
  const panelY = useTransform(progress, pk.y.positions, pk.y.values);

  const copyStyle = { opacity: copyOpacity, y: copyY };

  return (
    <motion.div
      className={`flight-layer scene-${scene.kind}`}
      data-scene={scene.id}
      style={{ opacity, pointerEvents }}
      aria-label={scene.kind === 'hero' ? 'SARAB' : scene.title}
    >
      <motion.div className="photo" style={{ scale }} aria-hidden="true">
        <img className="photo-img" src={asset(scene.img)} alt="" />
      </motion.div>
      <div className={`scrim ${SCRIM[scene.kind]}`} />

      {scene.kind === 'hero' && (
        <>
          <motion.span
            className="watermark"
            aria-hidden="true"
            style={{ opacity: copyOpacity }}
          >
            SARAB
          </motion.span>
          <motion.div className="hero-copy" style={copyStyle}>
            {scene.eyebrow && <p className="eyebrow">{scene.eyebrow}</p>}
            <h1 className="hero-title">{scene.title}</h1>
            {scene.sub && <p className="hero-sub">{scene.sub}</p>}
            {scene.body && <p className="hero-tag">{scene.body}</p>}
            <a
              className="hero-cta"
              href="#reserve"
              onClick={(e) => {
                e.preventDefault();
                scrollToScene('reserve');
              }}
            >
              Reserve
            </a>
          </motion.div>
          <motion.a
            className="scroll-hint"
            href="#pool"
            aria-label="Scroll to the pool deck"
            style={{ opacity: copyOpacity }}
            onClick={(e) => {
              e.preventDefault();
              scrollToScene('pool');
            }}
          >
            <span aria-hidden="true" />
          </motion.a>
        </>
      )}

      {scene.kind === 'chapter' && (
        <motion.div className="chapter-copy" style={copyStyle}>
          <p className="chapter-line">{scene.title}</p>
        </motion.div>
      )}

      {scene.kind === 'photo' && (
        <motion.div className="photo-copy" style={copyStyle}>
          {scene.eyebrow && <p className="eyebrow">{scene.eyebrow}</p>}
          <h2 className="photo-title">{scene.title}</h2>
          {scene.sub && <p className="photo-sub">{scene.sub}</p>}
          {scene.body && <p className="photo-body">{scene.body}</p>}
        </motion.div>
      )}

      {scene.kind === 'closing' && (
        <>
          <motion.div className="closing-copy" style={copyStyle}>
            <p className="chapter-line">{scene.title}</p>
          </motion.div>
          <motion.div
            className="reserve-panel"
            style={{ opacity: panelOpacity, y: panelY }}
          >
            <p className="reserve-eyebrow">SARAB · PENTHOUSE 01</p>
            <h2 className="reserve-title">Reserve a private viewing</h2>
            <ul className="reserve-specs" aria-label="Residence details">
              {RESERVE_SPECS.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            <a className="reserve-btn" href={reserveHref()}>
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
 * The pinned scroll-driven camera flight.
 * One tall container (one viewport of scroll per scene) holds a sticky
 * full-screen stage. Scroll progress drives each room's photo zoom and
 * the crossfades between rooms, so the camera flies forward into the
 * property instead of the page scrolling past stacked banners.
 */
export default function Flight() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });
  const isMobile = useIsMobile();
  const reduced = usePrefersReducedMotion();
  const zoomMax = reduced ? 1 : isMobile ? ZOOM_MOBILE : ZOOM_DESKTOP;
  const rise = reduced ? 0 : 28;

  return (
    <div
      ref={containerRef}
      id="flight"
      className="flight"
      style={{ height: `${SCENES.length * 100}svh` }}
    >
      <div className="flight-stage">
        {SCENES.map((scene, i) => (
          <FlightLayer
            key={scene.id}
            scene={scene}
            index={i}
            progress={scrollYProgress}
            zoomMax={zoomMax}
            rise={rise}
          />
        ))}
      </div>
    </div>
  );
}
