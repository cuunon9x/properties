import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { asset } from '../lib/assets';
import {
  RESERVE_SPECS,
  reserveHref,
  type Scene,
} from '../data/scenes';

const EASE = [0.19, 1, 0.22, 1] as const;

/** Fade + rise when a block arrives in view (replays when scrolling back). */
function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: false, amount: 0.4 }}
      transition={{ duration: 0.9, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Full-bleed photograph: a slow Ken Burns breathing (CSS, on the img)
 * plus a gentle scroll parallax (Motion, on the wrapper) so the camera
 * feels like it is drifting through the scene as the page scrolls.
 */
function Photo({ src, alt }: { src: string; alt: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], ['-5%', '5%']);
  return (
    <motion.div ref={ref} className="photo" style={{ y }} aria-hidden={alt === ''}>
      <img className="photo-img" src={asset(src)} alt={alt} />
    </motion.div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}

/** The dark reserve sheet that rises over the closing image. */
function ReservePanel() {
  return (
    <motion.div
      className="reserve-panel"
      initial={{ opacity: 0, y: 90 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: false, amount: 0.3 }}
      transition={{ type: 'spring', stiffness: 90, damping: 18 }}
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
  );
}

export default function SceneSection({ scene }: { scene: Scene }) {
  if (scene.kind === 'hero') {
    return (
      <section id={scene.id} className="scene scene-hero" aria-label="SARAB">
        <Photo src={scene.img} alt="" />
        <div className="scrim scrim-hero" />
        <span className="watermark" aria-hidden="true">
          SARAB
        </span>
        <div className="hero-copy">
          {scene.eyebrow && (
            <Reveal>
              <Eyebrow>{scene.eyebrow}</Eyebrow>
            </Reveal>
          )}
          <Reveal delay={0.12}>
            <h1 className="hero-title">{scene.title}</h1>
          </Reveal>
          {scene.sub && (
            <Reveal delay={0.24}>
              <p className="hero-sub">{scene.sub}</p>
            </Reveal>
          )}
          {scene.body && (
            <Reveal delay={0.34}>
              <p className="hero-tag">{scene.body}</p>
            </Reveal>
          )}
          <Reveal delay={0.44}>
            <a className="hero-cta" href="#reserve">
              Reserve
            </a>
          </Reveal>
        </div>
        <a className="scroll-hint" href="#pool" aria-label="Scroll to the pool deck">
          <span aria-hidden="true" />
        </a>
      </section>
    );
  }

  if (scene.kind === 'chapter') {
    return (
      <section id={scene.id} className="scene scene-chapter" aria-label={scene.title}>
        <Photo src={scene.img} alt="" />
        <div className="scrim scrim-chapter" />
        <div className="chapter-copy">
          <Reveal>
            <p className="chapter-line">{scene.title}</p>
          </Reveal>
        </div>
      </section>
    );
  }

  if (scene.kind === 'closing') {
    return (
      <section id={scene.id} className="scene scene-closing" aria-label="Reserve a private viewing">
        <Photo src={scene.img} alt="" />
        <div className="scrim scrim-closing" />
        <div className="closing-copy">
          <Reveal>
            <p className="chapter-line">{scene.title}</p>
          </Reveal>
        </div>
        <ReservePanel />
      </section>
    );
  }

  // 'photo' — a room, captioned bottom-left like the reel.
  return (
    <section id={scene.id} className="scene scene-photo" aria-label={scene.title}>
      <Photo src={scene.img} alt="" />
      <div className="scrim scrim-photo" />
      <div className="photo-copy">
        {scene.eyebrow && (
          <Reveal>
            <Eyebrow>{scene.eyebrow}</Eyebrow>
          </Reveal>
        )}
        <Reveal delay={0.12}>
          <h2 className="photo-title">{scene.title}</h2>
        </Reveal>
        {scene.sub && (
          <Reveal delay={0.24}>
            <p className="photo-sub">{scene.sub}</p>
          </Reveal>
        )}
        {scene.body && (
          <Reveal delay={0.3}>
            <p className="photo-body">{scene.body}</p>
          </Reveal>
        )}
      </div>
    </section>
  );
}
