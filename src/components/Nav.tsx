import { useState } from 'react';
import { NAV_LINKS, reserveHref } from '../data/scenes';

/**
 * Slim fixed top navigation, as in the reel: SARAB wordmark left,
 * centre pill links (TOWER / LIVING / SUITES), a RESERVE A VIEWING
 * pill button and a menu icon right. On a phone the centre links
 * hide and the menu icon opens a full-screen overlay menu.
 * The site is locked (no scroll), so the bar always carries its
 * dark translucent background. Links fly to their room via
 * onNavigate — there is nothing to scroll to.
 */
export default function Nav({ onNavigate }: { onNavigate: (target: string) => void }) {
  const [menuOpen, setMenuOpen] = useState(false);

  const go = (target: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setMenuOpen(false);
    onNavigate(target);
  };

  return (
    <>
      <header className="nav scrolled">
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
