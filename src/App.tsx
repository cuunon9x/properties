import Nav from './components/Nav';
import Flight from './components/Flight';

/**
 * SARAB — a single ultra-luxury seaside penthouse, told as one
 * continuous camera flight into the property: tower → pool → living
 * room → master suite → reserve. A recreation of the Samana Studio
 * reel concept (facebook.com/reel/1163828072917694). The flight is a
 * pinned scroll-driven stage: each room crossfades out of the previous
 * one as its photo zooms in, so the camera flies forward through the
 * apartment instead of the page scrolling past stacked banners.
 * No booking backend: the reserve button is a mailto, and the price
 * is 'Price on request' exactly as the reel shows it.
 */
export default function App() {
  return (
    <div className="app">
      <Nav />
      <main>
        <Flight />
      </main>
      <footer className="foot">
        <p>SARAB — A residence above the Gulf · Penthouse 01</p>
        <p>Price on request · Released by invitation</p>
      </footer>
    </div>
  );
}
