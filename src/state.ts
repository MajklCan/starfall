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
