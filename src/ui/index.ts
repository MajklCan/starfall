/**
 * UI bootstrap: builds the DOM overlay (HUD, panels, toasts, title), aligns
 * it to the letterboxed Phaser canvas every frame, subscribes to the sim
 * event republish, and runs the rAF read loop over getWorld() snapshots.
 * Owned by the ui agent.
 */

import './style.css';
import { getWorld, onSimEvents } from '../state';
import { el, initTooltip } from './dom';
import { hintsFrame } from './hints';
import { Hud } from './hud';
import { panels } from './panels';
import { handleSimEvents, initToasts, toastsFrame } from './toasts';
import { initTitle, titleFrame } from './title';
import { installKeyboard } from './input';
import { inventoryPanel } from './inventory-ui';
import { buildPanel } from './build-menu';
import { apothecaryPanel, marketPanel, shopPanel } from './shop-ui';
import { travelPanel } from './travel-ui';
import { rocketPanel, techPanel } from './tech-ui';
import { helpPanel, pausePanel } from './pause-menu';

export function initUi(): void {
  const host = document.getElementById('app') ?? document.body;
  const root = el('div');
  root.id = 'ui-root';
  host.appendChild(root);

  initTooltip();
  const hud = new Hud(root);
  panels.init(root);
  for (const def of [
    inventoryPanel,
    buildPanel,
    shopPanel,
    marketPanel,
    apothecaryPanel,
    travelPanel,
    techPanel,
    rocketPanel,
    pausePanel,
    helpPanel,
  ]) {
    panels.register(def);
  }
  initToasts(root);
  initTitle(root);
  installKeyboard();

  onSimEvents((events) => {
    const world = getWorld();
    if (world) handleSimEvents(events, world);
  });

  // Align the overlay to the (FIT-letterboxed) canvas bounds each frame.
  let lastRect = '';
  const align = (): void => {
    const canvas = document.querySelector<HTMLCanvasElement>('#game-root canvas');
    let left = 0;
    let top = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    if (canvas) {
      const r = canvas.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) {
        left = Math.round(r.left);
        top = Math.round(r.top);
        width = Math.round(r.width);
        height = Math.round(r.height);
      }
    }
    const sig = `${left},${top},${width},${height}`;
    if (sig === lastRect) return;
    lastRect = sig;
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
    root.style.width = `${width}px`;
    root.style.height = `${height}px`;
  };

  const frame = (): void => {
    align();
    const world = getWorld();
    if (world) {
      titleFrame(world);
      hud.update(world);
      panels.frame(world);
      toastsFrame(world);
      hintsFrame(world);
    }
  };
  const loop = (): void => {
    frame();
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  // rAF stops in hidden tabs while the sim keeps stepping (background timer in
  // GameScene) — keep the DOM HUD/toasts/death overlay live on a coarse timer.
  window.setInterval(() => {
    if (document.hidden) frame();
  }, 250);
}
