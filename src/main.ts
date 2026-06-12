/**
 * STARFALL entry point. Boots Phaser with the GameScene and (phase 2) wires
 * the DOM HUD. ⚠ The `ui` agent (phase 2) extends this file + index.html with
 * the full HUD/panels; keep the Phaser boot block intact.
 */

import Phaser from 'phaser';
import { RENDER } from './config';
import { GameScene } from './render/game-scene';

declare const __APP_VERSION__: string;

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: RENDER.WIDTH,
  height: RENDER.HEIGHT,
  parent: 'game-root',
  backgroundColor: RENDER.BACKGROUND_COLOR,
  pixelArt: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    antialiasGL: false,
  },
  scene: [GameScene],
};

new Phaser.Game(config);

const versionEl = document.getElementById('build-info');
if (versionEl) versionEl.textContent = `STARFALL v${__APP_VERSION__}`;
