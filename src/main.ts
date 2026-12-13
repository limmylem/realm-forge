import './ui/styles.css';
import { App } from './app';

const mapRoot = document.getElementById('map-root')!;
const uiRoot = document.getElementById('ui-root')!;

new App(mapRoot, uiRoot).start().catch((err) => {
  console.error(err);
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = `Realmforge could not start: ${(err as Error).message}. This game needs a browser with WebGL.`;
  document.body.append(box);
});
