/**
 * Pause menu (Esc with nothing open): Resume / Save now / New Game (two-step
 * confirm) / volume sliders / controls. The only panel that pauses the sim.
 * Also the small [?] help panel. Owned by the ui agent.
 */

import { getAudio, type AudioChannel } from '@render/audio';
import { MapId, RESOURCE_COUNT, ResourceId, type ResourceIdValue } from '@sim/ids';
import { SAVE_KEY, readSaveMeta, saveToLocalStorage } from '@sim/save-load';
import { enqueueInput, getWorld } from '../state';
import { btn, controlsList, el, richText } from './dom';
import { panels, type PanelDef } from './panels';
import { saveSummary } from './title';
import { showToast } from './toasts';

function volumeRow(channel: AudioChannel): HTMLElement {
  const audio = getAudio();
  const row = el('label', 'sf-vol-row');
  row.appendChild(el('span', 'sf-vol-label', channel.toUpperCase()));
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '100';
  input.value = `${Math.round(audio.getVolume(channel) * 100)}`;
  const val = el('span', 'sf-vol-val', `${input.value}%`);
  input.addEventListener('input', () => {
    const v = Number(input.value) / 100;
    audio.setVolume(channel, v);
    val.textContent = `${Math.round(v * 100)}%`;
  });
  row.append(input, val);
  return row;
}

export const pausePanel: PanelDef = {
  id: 'pause',
  title: 'Paused — ECHO Standby',
  className: 'sf-w-pause',
  pausesGame: true,
  signature() {
    return 'pause';
  },
  render(body) {
    const col = el('div', 'sf-pause');

    const resume = btn('RESUME', 'primary wide');
    resume.addEventListener('click', () => panels.close());
    col.appendChild(resume);

    const save = btn('SAVE NOW', 'wide');
    save.addEventListener('click', () => {
      const world = getWorld();
      if (!world) return;
      saveToLocalStorage(world);
      showToast('Game saved.');
      refreshLoadButton();
    });
    col.appendChild(save);

    // Load last save — reverts to the stored save (inline two-step confirm so
    // a misclick can't wipe the current run's progress). Shows what it loads.
    const loadWrap = el('div', 'sf-pause-ng');
    const refreshLoadButton = (): void => {
      loadWrap.replaceChildren();
      const meta = readSaveMeta();
      const load = btn('LOAD LAST SAVE', 'wide');
      if (!meta) {
        load.classList.add('dev');
        (load as HTMLButtonElement).disabled = true;
        load.appendChild(el('span', 'sf-btn-sub', 'No save yet'));
        loadWrap.appendChild(load);
        return;
      }
      load.appendChild(el('span', 'sf-btn-sub', saveSummary(meta)));
      load.addEventListener('click', () => {
        loadWrap.replaceChildren();
        loadWrap.appendChild(el('span', 'sf-pause-confirm', 'Load save? Progress since your last save is lost.'));
        const yes = btn('LOAD', 'sm');
        yes.addEventListener('click', () => {
          location.href = '?continue=1';
        });
        const no = btn('CANCEL', 'sm');
        no.addEventListener('click', refreshLoadButton);
        loadWrap.append(yes, no);
      });
      loadWrap.appendChild(load);
    };
    refreshLoadButton();
    col.appendChild(loadWrap);

    // New game — inline two-step confirm.
    const ngWrap = el('div', 'sf-pause-ng');
    const newGame = btn('NEW GAME', 'danger wide');
    newGame.addEventListener('click', () => {
      ngWrap.replaceChildren();
      ngWrap.appendChild(el('span', 'sf-pause-confirm', 'Wipe save and restart?'));
      const yes = btn('YES', 'danger sm');
      yes.addEventListener('click', () => {
        try {
          localStorage.removeItem(SAVE_KEY);
        } catch {
          /* private mode — ?new=1 still boots fresh */
        }
        location.href = '?new=1';
      });
      const no = btn('CANCEL', 'sm');
      no.addEventListener('click', () => ngWrap.replaceChildren(newGame));
      ngWrap.append(yes, no);
    });
    ngWrap.appendChild(newGame);
    col.appendChild(ngWrap);

    const volumes = el('div', 'sf-volumes');
    volumes.appendChild(el('div', 'sf-col-head', 'Audio'));
    volumes.appendChild(volumeRow('master'));
    volumes.appendChild(volumeRow('music'));
    volumes.appendChild(volumeRow('sfx'));
    col.appendChild(volumes);

    // Dev cheat — quick resource grant for testing the build/tech loop.
    col.appendChild(el('div', 'sf-col-head', 'Dev'));
    const cheat = btn('CHEAT: +500 ALL RESOURCES', 'wide dev');
    cheat.addEventListener('click', () => {
      const world = getWorld();
      if (!world) return;
      for (let r = 0; r < RESOURCE_COUNT; r++) {
        enqueueInput({ kind: 'cheatGrant', resource: r as ResourceIdValue, amount: 500 });
      }
      enqueueInput({ kind: 'cheatGrant', resource: ResourceId.GOLD, amount: 1500 });
      showToast('Cheat: +500 of everything (+2000 gold).');
    });
    col.appendChild(cheat);

    const toBase = btn('CHEAT: TELEPORT TO BASE', 'wide dev');
    toBase.addEventListener('click', () => {
      const world = getWorld();
      if (!world) return;
      enqueueInput({ kind: 'travel', mapId: MapId.BASE });
      panels.close();
      showToast('Teleported to the Crash Site.');
    });
    col.appendChild(toBase);

    col.appendChild(el('div', 'sf-col-head', 'Controls'));
    col.appendChild(controlsList());
    body.appendChild(col);
  },
};

const HOW_DO_I: ReadonlyArray<readonly [string, string]> = [
  ['Collect resources', 'Slash [Q] trees, rocks and ore nodes — production buildings automate it later.'],
  ['Build', 'Press [B] at the Crash Site, pick a building, click a clear flat spot.'],
  ['Travel', 'Stand at a Waystone and press [F] to pick a destination — travel is free.'],
  ['Get gear', 'Enemies, crates and chests drop loot; the Blacksmith sells era-gated stock.'],
  ['Win', 'Build all five keystones, fund the Rocket in 3 stages at the Assembly, launch.'],
];

export const helpPanel: PanelDef = {
  id: 'help',
  title: 'Field Manual',
  signature() {
    return 'help';
  },
  render(body) {
    body.appendChild(
      el('div', 'sf-help-loop', 'Fight → Loot → Build → Advance the tech tree → Launch')
    );
    body.appendChild(controlsList());
    body.appendChild(el('div', 'sf-col-head', 'How do I…?'));
    const howto = el('div', 'sf-howto');
    for (const [q, a] of HOW_DO_I) {
      const row = el('div', 'sf-howto-row');
      row.appendChild(el('span', 'sf-howto-q', q));
      row.appendChild(richText(a, 'sf-howto-a'));
      howto.appendChild(row);
    }
    body.appendChild(howto);
    body.appendChild(
      el(
        'div',
        'sf-help-tips',
        'Harvest resource nodes with Q. Smash crates and chests for loot. Waystones travel ' +
          'between maps. Keystone buildings advance your era — better shop stock, faster ' +
          'production. Each wild map hides a boss with a guaranteed unique legendary. ' +
          'Death is soft: ECHO reconstitutes you at the Crash Site with everything kept.'
      )
    );
  },
};
