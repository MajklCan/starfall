/**
 * DOM keyboard capture for PANEL keys only — I/Tab (inventory), B (build),
 * F (interact), Esc (close → pause), ? (help). Gameplay keys (WASD/Q/E/1,
 * pointer) belong to GameScene. Owned by the ui agent.
 */

import { MapId } from '@sim/ids';
import { getPlacementMode, getWorld, setPlacementMode } from '../state';
import { nearestInteractable } from './interact';
import { panels } from './panels';
import { isStarted } from './title';
import { showToast } from './toasts';

export function installKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    if (e.repeat || !isStarted()) return;
    const world = getWorld();
    if (!world || world.victory) return;

    // Don't fight text-editing targets (none exist today; future-proofing).
    const target = e.target as HTMLElement | null;
    if (target instanceof HTMLInputElement && target.type === 'text') return;
    if (target instanceof HTMLTextAreaElement) return;

    switch (e.key) {
      case 'Escape':
        if (getPlacementMode() !== null) {
          setPlacementMode(null);
        } else if (panels.openId !== null) {
          panels.close();
        } else {
          panels.open('pause');
        }
        break;
      case 'Tab':
        e.preventDefault();
        panels.toggle('inventory');
        break;
      case 'i':
      case 'I':
        panels.toggle('inventory');
        break;
      case 'b':
      case 'B':
        if (world.mapId !== MapId.BASE) {
          showToast('The build menu only works at the Crash Site.', true);
        } else {
          panels.toggle('build');
        }
        break;
      case 'f':
      case 'F': {
        const hit = nearestInteractable(world);
        if (hit) panels.toggle(hit.panelId);
        break;
      }
      case '?':
        panels.toggle('help');
        break;
      default:
        break;
    }
  });
}
