/**
 * Shared world handle + event bus between GameScene (render) and the DOM UI.
 * GameScene owns the SimWorld and registers it here; the UI reads snapshots
 * each frame and enqueues SimInputs. GameScene drains world.events once per
 * frame and republishes them through emitSimEvents for UI subscribers.
 */

import type { SimEvent, SimInput, SimWorld } from '@sim/types';

let world: SimWorld | null = null;
const eventHandlers: Array<(events: SimEvent[]) => void> = [];

export function setWorld(w: SimWorld): void {
  world = w;
}

export function getWorld(): SimWorld | null {
  return world;
}

export function enqueueInput(input: SimInput): void {
  world?.inputs.push(input);
}

/** UI subscribes; GameScene publishes its per-frame event drain. */
export function onSimEvents(handler: (events: SimEvent[]) => void): void {
  eventHandlers.push(handler);
}

export function emitSimEvents(events: SimEvent[]): void {
  if (events.length === 0) return;
  for (const h of eventHandlers) h(events);
}

/**
 * Item-icon bridge: GameScene registers a provider that resolves
 * (modelKind, tier) → baked-texture data URL (textures.getBase64). The DOM UI
 * renders inventory/shop icons through it. Null until textures are baked.
 */
type IconProvider = (modelKind: string, tier: number) => string | null;
let iconProvider: IconProvider | null = null;

export function registerIconProvider(fn: IconProvider): void {
  iconProvider = fn;
}

export function getItemIcon(modelKind: string, tier: number): string | null {
  return iconProvider ? iconProvider(modelKind, tier) : null;
}

/**
 * Building-placement mode: the UI sets the defId when the player picks a
 * building from the build menu; GameScene renders the green/red ghost at the
 * hovered tile (via canPlaceBuilding), pushes the 'build' input on click, and
 * clears the mode. Esc/UI can clear it too.
 */
let placementDefId: number | null = null;

export function setPlacementMode(defId: number | null): void {
  placementDefId = defId;
}

export function getPlacementMode(): number | null {
  return placementDefId;
}
