/**
 * STARFALL entry point. Boots Phaser with the GameScene, then mounts the DOM
 * UI overlay (HUD, panels, toasts, title) which reads getWorld() snapshots on
 * its own rAF loop. Owned by the ui agent — keep the Phaser boot block intact.
 */

import Phaser from 'phaser';
import { RENDER } from './config';
import { GameScene } from './render/game-scene';
import { initUi } from './ui';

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
initUi();

const versionEl = document.getElementById('build-info');
if (versionEl) versionEl.textContent = `STARFALL v${__APP_VERSION__}`;
