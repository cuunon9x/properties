import Nav from './components/Nav';
import SceneSection from './components/SceneSection';
import { SCENES } from './data/scenes';

/**
 * SARAB — a single ultra-luxury seaside penthouse, told as one
 * continuous scroll journey: tower → pool → living room → master
 * suite → reserve. A recreation of the Samana Studio reel concept
 * (facebook.com/reel/1163828072917694). No booking backend: the
 * reserve button is a mailto, and the price is 'Price on request'
 * exactly as the reel shows it.
 */
export default function App() {
  return (
    <div className="app">
      <Nav />
      <main>
        {SCENES.map((scene) => (
          <SceneSection key={scene.id} scene={scene} />
        ))}
      </main>
      <footer className="foot">
        <p>SARAB — A residence above the Gulf · Penthouse 01</p>
        <p>Price on request · Released by invitation</p>
      </footer>
    </div>
  );
}
