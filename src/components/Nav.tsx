import { useEffect, useState } from 'react';
import { NAV_LINKS, reserveHref } from '../data/scenes';
import { scrollToScene } from '../lib/flight';

/**
 * Slim fixed top navigation, as in the reel: SARAB wordmark left,
 * centre pill links (TOWER / LIVING / SUITES), a RESERVE A VIEWING
 * pill button and a menu icon right. On a phone the centre links
 * hide and the menu icon opens a full-screen overlay menu.
 * The bar gains a dark translucent background once the page scrolls.
 * Links scroll to their scene's offset inside the pinned flight
 * (there are no stacked sections to anchor to), so they call
 * scrollToScene instead of relying on the href jump.
 */
export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const go = (target: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setMenuOpen(false);
    scrollToScene(target);
  };

  return (
    <>
      <header className={`nav${scrolled ? ' scrolled' : ''}`}>
        <a
          className="nav-wordmark"
          href="#tower"
          aria-label="SARAB — back to the top"
          onClick={go('tower')}
        >
          SARAB
        </a>
        <nav className="nav-links" aria-label="Sections">
          {NAV_LINKS.map((l) => (
            <a key={l.target} href={`#${l.target}`} onClick={go(l.target)}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="nav-right">
          <a className="nav-reserve" href="#reserve" onClick={go('reserve')}>
            RESERVE A VIEWING
          </a>
          <button
            type="button"
            className="nav-menu-btn"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span aria-hidden="true" />
            <span aria-hidden="true" />
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="menu-overlay" role="dialog" aria-label="Menu">
          <button
            type="button"
            className="menu-close"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
          >
            ✕
          </button>
          <nav className="menu-links" aria-label="Menu sections">
            {NAV_LINKS.map((l) => (
              <a
                key={l.target}
                href={`#${l.target}`}
                onClick={go(l.target)}
              >
                {l.label}
              </a>
            ))}
          </nav>
          <a
            className="menu-reserve"
            href={reserveHref()}
            onClick={() => setMenuOpen(false)}
          >
            Reserve a private viewing
          </a>
          <p className="menu-foot">SARAB · PENTHOUSE 01 — Price on request</p>
        </div>
      )}
    </>
  );
}
