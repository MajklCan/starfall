/**
 * Panel host: one mutually-exclusive window (inventory, build, shops, travel,
 * tech, rocket, pause, help). Panels re-render only when their cheap state
 * signature changes, so hover states aren't constantly destroyed.
 * Owned by the ui agent.
 */

import type { SimWorld } from '@sim/types';
import { getAudio } from '@render/audio';
import { getWorld } from '../state';
import { el, hideTooltip } from './dom';

export interface PanelDef {
  id: string;
  title: string;
  /** Extra class on the window for per-panel widths. */
  className?: string;
  /** Pause menu only: pauses the sim while open. */
  pausesGame?: boolean;
  render(body: HTMLElement, world: SimWorld): void;
  /** Cheap change signature; the body re-renders when it differs. */
  signature(world: SimWorld): string;
  onClose?(): void;
}

class PanelHost {
  private defs = new Map<string, PanelDef>();
  private current: PanelDef | null = null;
  private lastSig = '';
  private windowEl!: HTMLElement;
  private titleEl!: HTMLElement;
  private bodyEl!: HTMLElement;

  init(root: HTMLElement): void {
    this.windowEl = el('div', 'sf-window sf-scanlines hidden');
    const head = el('div', 'sf-window-head');
    this.titleEl = el('div', 'sf-window-title');
    const escChip = el('span', 'sf-chip');
    escChip.appendChild(el('span', 'sf-key', 'Esc'));
    escChip.appendChild(el('span', '', 'close'));
    const close = el('button', 'sf-window-close', '✕');
    close.addEventListener('click', () => this.close());
    head.append(this.titleEl, escChip, close);
    this.bodyEl = el('div', 'sf-window-body');
    this.windowEl.append(head, this.bodyEl);
    root.appendChild(this.windowEl);
  }

  register(def: PanelDef): void {
    this.defs.set(def.id, def);
  }

  get openId(): string | null {
    return this.current ? this.current.id : null;
  }

  open(id: string): void {
    const def = this.defs.get(id);
    const world = getWorld();
    if (!def || !world) return;
    if (this.current) this.closeInternal(world, false);
    this.current = def;
    this.titleEl.textContent = def.title;
    this.windowEl.className = `sf-window sf-scanlines ${def.className ?? ''}`.trim();
    if (def.pausesGame) world.paused = true;
    this.renderBody(def, world);
    getAudio().playCue({ kind: 'ui_open', x: -1, y: -1 });
  }

  close(): void {
    const world = getWorld();
    if (!this.current || !world) return;
    this.closeInternal(world, true);
  }

  toggle(id: string): void {
    if (this.current?.id === id) this.close();
    else this.open(id);
  }

  /** Per-frame: re-render the open panel when its signature changes. */
  frame(world: SimWorld): void {
    const def = this.current;
    if (!def) return;
    const sig = def.signature(world);
    if (sig !== this.lastSig) this.renderBody(def, world);
  }

  private renderBody(def: PanelDef, world: SimWorld): void {
    hideTooltip();
    this.lastSig = def.signature(world);
    this.bodyEl.replaceChildren();
    def.render(this.bodyEl, world);
    this.windowEl.classList.remove('hidden');
  }

  private closeInternal(world: SimWorld, playCue: boolean): void {
    const def = this.current;
    if (!def) return;
    this.current = null;
    this.lastSig = '';
    this.windowEl.classList.add('hidden');
    this.bodyEl.replaceChildren();
    hideTooltip();
    if (def.pausesGame) world.paused = false;
    def.onClose?.();
    if (playCue) getAudio().playCue({ kind: 'ui_close', x: -1, y: -1 });
  }
}

export const panels = new PanelHost();
