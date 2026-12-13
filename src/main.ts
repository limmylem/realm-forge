import './ui/styles.css';
import { App } from './app';

const mapRoot = document.getElementById('map-root')!;
const uiRoot = document.getElementById('ui-root')!;

const app = new App(mapRoot, uiRoot);
// A handle for automated browser checks and curious players: window.realmforge.
(window as unknown as { realmforge: App }).realmforge = app;
app.start().catch((err) => {
  console.error(err);
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = `Realmforge could not start: ${(err as Error).message}. This game needs a browser with WebGL.`;
  document.body.append(box);
});
