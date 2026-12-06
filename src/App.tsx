import Nav from './components/Nav';
import Flight from './components/Flight';
import { useFlight } from './lib/flight';

/**
 * SARAB — a single ultra-luxury seaside penthouse, told as one
 * continuous camera flight into the property: tower → pool → living
 * room → master suite → reserve. A recreation of the Samana Studio
 * reel concept (facebook.com/reel/1163828072917694). The site is
 * LOCKED (no scrolling): the user clicks — or presses a key — and
 * the camera flies into the next room, with the chapter lines as
 * pass-through beats between rooms. No booking backend: the reserve
 * button is a mailto, and the price is 'Price on request' exactly
 * as the reel shows it.
 */
export default function App() {
  const flight = useFlight();
  return (
    <div className="app">
      <Nav onNavigate={flight.goToScene} />
      <main>
        <Flight controller={flight} />
      </main>
    </div>
  );
}
