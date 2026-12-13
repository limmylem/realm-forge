import { MAP_SIZES, MAP_SIZE_KEYS, type MapSizeKey } from '../content/mapSizes';
import { BOT_COUNT, DEFAULT_PEACE_DAYS, DEFAULT_YEARS, PERSONALITIES } from '../content/lords';
import { HIRING_REFRESH_DAYS, PROFESSIONS, TRAITS, hireFee } from '../content/people';
import { UNITS, troopCount, type Troops } from '../content/units';
import type { CommandResult, RealmCommand } from '../core/realm/commands';
import { isHiringDay, tavernLevels } from '../core/realm/people';
import { PLAYER_ID, type Person, type RealmState } from '../core/realm/state';
import { dominationTarget, lordScore } from '../core/realm/victory';
import type { NewGameOptions } from '../core/realm/setup';
import { tickToDate, formatDate } from '../core/time';
import { closeDialog, deleteButton, openDialog, randomSeed } from './dialogs';
import { button, el } from './dom';
import { fmt, fmt1, placeName, swatch } from './uiKit';
import type { World } from '../core/world/world';

// ---------- New game ----------

export interface NewGameChoice {
  seed: string;
  size: MapSizeKey;
  options: Required<Pick<NewGameOptions, 'playerName' | 'peaceDays' | 'bots' | 'years'>>;
}

export function showNewGameDialog(current: { size: MapSizeKey; playerName: string; peaceDays: number; bots: number; years: number }, onCreate: (choice: NewGameChoice) => void): void {
  const seedInput = el('input', 'text-input');
  seedInput.type = 'text';
  seedInput.value = randomSeed();
  seedInput.maxLength = 64;
  seedInput.spellcheck = false;
  seedInput.setAttribute('aria-label', 'World seed');

  const nameInput = el('input', 'text-input');
  nameInput.type = 'text';
  nameInput.maxLength = 24;
  nameInput.placeholder = 'You';
  nameInput.value = current.playerName === 'You' ? '' : current.playerName;
  nameInput.setAttribute('aria-label', 'Your name');

  const sizes = el('div', 'size-options');
  sizes.setAttribute('role', 'radiogroup');
  let size: MapSizeKey = current.size;
  for (const key of MAP_SIZE_KEYS) {
    const s = MAP_SIZES[key];
    const radio = el('input');
    radio.type = 'radio';
    radio.name = 'map-size';
    radio.checked = key === current.size;
    radio.addEventListener('change', () => (size = key));
    sizes.append(el('label', 'size-option', radio, el('span', 'size-name', s.name), el('span', 'size-detail', `${(s.width * s.height).toLocaleString()} tiles · ${s.provinces} provinces`)));
  }

  const select = (label: string, values: [number, string][], value: number) => {
    const sel = el('select', 'overlay-select');
    sel.setAttribute('aria-label', label);
    for (const [v, text] of values) {
      const o = el('option', undefined, text);
      o.value = String(v);
      o.selected = v === value;
      sel.append(o);
    }
    return sel;
  };
  const bots = select('Rival lords', [[1, '1 rival'], [2, '2 rivals'], [3, '3 rivals'], [4, '4 rivals'], [5, '5 rivals']], current.bots);
  const peace = select('Peace at the start', [[0, 'No peace'], [15, '15 days'], [30, '30 days'], [60, '60 days']], current.peaceDays);
  const years = select('Time limit', [[3, '3 years'], [5, '5 years'], [10, '10 years'], [0, 'None']], current.years);

  const create = () => {
    close();
    onCreate({
      seed: seedInput.value.trim() || randomSeed(),
      size,
      options: { playerName: nameInput.value.trim() || 'You', peaceDays: Number(peace.value), bots: Number(bots.value), years: Number(years.value) },
    });
  };
  for (const input of [seedInput, nameInput]) input.addEventListener('keydown', (e) => e.key === 'Enter' && create());

  const body = el(
    'div',
    'dialog-body',
    el('label', 'field-label', 'Your name'),
    nameInput,
    el('label', 'field-label', 'World seed'),
    el('div', 'seed-row', seedInput, button('Random', () => (seedInput.value = randomSeed()), 'btn')),
    el('p', 'muted small', 'The same seed and size always make the same world and the same rivals.'),
    el('div', 'field-label', 'Map size'),
    sizes,
    el(
      'div',
      'option-row',
      el('label', 'field-label', 'Rival lords', bots),
      el('label', 'field-label', 'Peace at the start', peace),
      el('label', 'field-label', 'Time limit', years),
    ),
    el(
      'p',
      'muted small',
      `During the peace, lords cannot attack each other, but anyone may take the free villages. If nobody has won when the time limit is reached, the strongest lord wins. The usual game has ${BOT_COUNT} rivals, ${DEFAULT_PEACE_DAYS} days of peace and ${DEFAULT_YEARS} years.`,
    ),
    el('p', 'warning small', 'Your current game will be replaced. Save it first if you want to keep it.'),
  );
  const close = openDialog('New game', body, el('div', 'dialog-foot', button('Start the game', create, 'btn btn-primary')));
}

// ---------- Rankings ----------

export function showRealmsDialog(realm: RealmState): void {
  const table = el('table', 'data-table');
  table.append(
    el(
      'tr',
      undefined,
      ...['Lord', 'Style', 'Settlements', 'People', 'Soldiers', 'Gold', 'Battles won / lost', 'Score'].map((h) => el('th', undefined, h)),
    ),
  );
  const rows = realm.lords
    .filter((l) => l.kind !== 'neutral')
    .map((l) => {
      let settlements = 0;
      let people = 0;
      let soldiers = 0;
      for (const s of realm.settlements) {
        if (s.owner !== l.id) continue;
        settlements++;
        people += s.pop;
        soldiers += troopCount(s.garrison);
      }
      for (const a of realm.armies) if (a.owner === l.id) soldiers += troopCount(a.troops);
      return { l, settlements, people, soldiers, score: lordScore(realm, l.id) };
    })
    .sort((a, b) => Number(b.l.alive) - Number(a.l.alive) || b.score - a.score);
  for (const r of rows) {
    const { l } = r;
    const style = l.kind === 'player' ? 'You' : l.personality ? PERSONALITIES[l.personality].name : '';
    const tr = el(
      'tr',
      `${l.alive ? '' : 'is-fallen'}${l.kind === 'player' ? ' is-you' : ''}`.trim(),
      el('td', 'lord-cell', swatch(l.color), l.name),
      el('td', undefined, style),
      el('td', 'num', l.alive ? String(r.settlements) : 'fallen'),
      el('td', 'num', fmt(r.people)),
      el('td', 'num', fmt(r.soldiers)),
      el('td', 'num', fmt(l.res.gold)),
      el('td', 'num', `${l.stats.won} / ${l.stats.lost}`),
      el('td', 'num', fmt(r.score)),
    );
    if (l.personality) tr.title = PERSONALITIES[l.personality].summary;
    table.append(tr);
  }
  const free = realm.settlements.filter((s) => s.owner === 0).length;
  const body = el(
    'div',
    'dialog-body',
    el('div', 'table-wrap', table),
    el('p', 'muted small', `${free} free ${free === 1 ? 'village belongs' : 'villages belong'} to no lord. Hold ${dominationTarget(realm)} of the ${realm.settlements.length} settlements to win, or be the last lord standing.`),
  );
  openDialog('Realms', body, undefined, 'dialog-wide');
}

// ---------- Court ----------

export interface CourtHost {
  realm(): RealmState;
  tick(): number;
  run(command: RealmCommand): CommandResult;
}

export function showCourtDialog(host: CourtHost): void {
  const body = el('div', 'dialog-body');
  const render = () => {
    const realm = host.realm();
    const lord = realm.lords[PLAYER_ID];
    const day = Math.floor(host.tick() / 24);
    let next = day + 1;
    while (!isHiringDay(next, PLAYER_ID) && next < day + HIRING_REFRESH_DAYS + 1) next++;
    const nextDate = tickToDate(next * 24);
    const staff = realm.people.filter((p) => p.owner === PLAYER_ID && p.hired);
    const candidates = realm.people.filter((p) => p.owner === PLAYER_ID && !p.hired);
    const taverns = tavernLevels(realm, PLAYER_ID);
    const wages = staff.reduce((sum, p) => sum + p.wage, 0);
    body.replaceChildren();

    const runAndRender = (c: RealmCommand) => {
      host.run(c);
      render();
    };

    body.append(el('h3', 'ps-title', `Your staff (${staff.length})`));
    if (staff.length) {
      const t = el('table', 'data-table');
      t.append(el('tr', undefined, ...['Name', 'Work', 'Skill', 'Trait', 'Wage a day', 'Works at', ''].map((h) => el('th', undefined, h))));
      for (const p of staff) t.append(staffRow(realm, p, runAndRender));
      body.append(el('div', 'table-wrap', t), el('p', 'muted small', `Wages: ${fmt1(wages)} gold a day in all. Staff without a post do nothing but still get paid.`));
    } else {
      body.append(el('p', 'muted small', 'Nobody works for you yet.'));
    }

    body.append(el('h3', 'ps-title', `Looking for work (${candidates.length})`));
    if (!taverns.total) {
      body.append(el('p', 'note warning small', 'Build a tavern in one of your settlements. Travellers looking for work gather there, and better taverns draw more skilled people.'));
    } else if (!candidates.length) {
      body.append(el('p', 'muted small', `Nobody is looking for work right now. New people arrive on ${formatDate(nextDate)}.`));
    } else {
      const t = el('table', 'data-table');
      t.append(el('tr', undefined, ...['Name', 'Work', 'Skill', 'Trait', 'Wage a day', 'To hire', ''].map((h) => el('th', undefined, h))));
      for (const p of candidates) {
        const fee = hireFee(p.wage);
        const hire = button('Hire', () => runAndRender({ type: 'hire', lord: PLAYER_ID, person: p.id }), 'btn btn-small btn-primary', `Pay ${fee} gold once, then ${fmt1(p.wage)} gold a day`);
        if (lord.res.gold < fee) {
          hire.disabled = true;
          hire.title = `You need ${fee} gold to hire ${p.name}.`;
        }
        t.append(
          el(
            'tr',
            undefined,
            el('td', undefined, p.name),
            el('td', undefined, PROFESSIONS[p.profession].name),
            el('td', 'num', stars(p.skill)),
            traitCell(p),
            el('td', 'num', fmt1(p.wage)),
            el('td', 'num', `${fee} gold`),
            el('td', undefined, hire),
          ),
        );
      }
      body.append(el('div', 'table-wrap', t), el('p', 'muted small', `New people arrive on ${formatDate(nextDate)}; anyone not hired by then moves on.`));
    }

    const help = el('dl', 'facts');
    for (const p of Object.values(PROFESSIONS)) help.append(el('dt', undefined, p.name), el('dd', undefined, `${p.summary} Each skill point: ${p.perSkill}.`));
    body.append(el('h3', 'ps-title', 'What they do'), help);
  };
  render();
  openDialog('Court', body, undefined, 'dialog-wide');
}

function stars(skill: number): string {
  return '★'.repeat(skill) + '☆'.repeat(Math.max(0, 5 - skill));
}

function traitCell(p: Person): HTMLElement {
  const td = el('td', undefined, TRAITS[p.trait].name);
  td.title = TRAITS[p.trait].effect;
  return td;
}

function staffRow(realm: RealmState, p: Person, run: (c: RealmCommand) => void): HTMLElement {
  const info = PROFESSIONS[p.profession];
  const post = el('select', 'overlay-select');
  post.setAttribute('aria-label', `Where ${p.name} works`);
  const add = (value: string, text: string) => {
    const o = el('option', undefined, text);
    o.value = value;
    post.append(o);
  };
  add('', 'Nowhere');
  if (info.place === 'settlement') {
    for (const s of realm.settlements) if (s.owner === PLAYER_ID) add(`settlement:${s.id}`, s.name);
  } else {
    for (const a of realm.armies) if (a.owner === PLAYER_ID && a.settlers === 0) add(`army:${a.id}`, `Army of ${troopCount(a.troops)}`);
  }
  post.value = p.post ? `${p.post.kind}:${p.post.id}` : '';
  post.addEventListener('change', () => {
    const [kind, id] = post.value.split(':');
    run({ type: 'assign', lord: PLAYER_ID, person: p.id, post: kind ? { kind: kind as 'settlement' | 'army', id: Number(id) } : null });
  });
  const dismiss = deleteButton(p.name, async () => run({ type: 'dismiss', lord: PLAYER_ID, person: p.id }), {
    idle: 'Dismiss',
    armed: 'Really?',
    title: `Let ${p.name} go`,
    armedTitle: `Click again to dismiss ${p.name}`,
  });
  dismiss.classList.add('btn-small');
  return el(
    'tr',
    undefined,
    el('td', undefined, p.name),
    el('td', undefined, info.name),
    el('td', 'num', stars(p.skill)),
    traitCell(p),
    el('td', 'num', fmt1(p.wage)),
    el('td', undefined, post),
    el('td', undefined, dismiss),
  );
}

// ---------- Battle report ----------

export function showReportDialog(realm: RealmState, world: World, id: number, onShow: (tile: number) => void): void {
  const r = realm.reports.find((x) => x.id === id);
  if (!r) return;
  const att = realm.lords[r.attacker];
  const def = realm.lords[r.defender];
  const name = (l: typeof att) => (l.kind === 'player' ? 'You' : l.kind === 'neutral' ? 'Free folk' : l.name);
  const place = r.settlement >= 0 ? realm.settlements[r.settlement].name : placeName(realm, world, r.tile);
  const table = el('table', 'data-table report-table');
  table.append(el('tr', undefined, el('th', undefined, ''), el('th', 'lord-cell', swatch(att.color), `${name(att)} (attacking)`), el('th', 'lord-cell', swatch(def.color), `${name(def)} (defending)`)));
  const cell = (before: Troops, after: Troops, k: number) => {
    if (!before[k]) return el('td', 'num muted', '–');
    const lost = before[k] - after[k];
    return el('td', 'num', `${fmt(before[k])} → ${fmt(after[k])}`, lost ? el('span', 'loss', ` (−${fmt(lost)})`) : null);
  };
  for (let k = 0; k < 3; k++) {
    if (!r.attackerBefore[k] && !r.defenderBefore[k]) continue;
    table.append(el('tr', undefined, el('td', undefined, UNITS[k].name), cell(r.attackerBefore, r.attackerAfter, k), cell(r.defenderBefore, r.defenderAfter, k)));
  }
  const total = (t: Troops) => troopCount(t);
  table.append(
    el(
      'tr',
      'total-row',
      el('td', undefined, 'In all'),
      el('td', 'num', `${fmt(total(r.attackerBefore))} → ${fmt(total(r.attackerAfter))}`),
      el('td', 'num', `${fmt(total(r.defenderBefore))} → ${fmt(total(r.defenderAfter))}`),
    ),
  );
  const winner = r.winner === 'attacker' ? att : def;
  const youWon = winner.id === PLAYER_ID;
  const youFought = r.attacker === PLAYER_ID || r.defender === PLAYER_ID;
  const verdict = `${name(winner)} won after ${r.rounds} ${r.rounds === 1 ? 'round' : 'rounds'}.${r.captured ? ` ${place} was captured.` : ''}`;
  const body = el(
    'div',
    'dialog-body',
    el('p', 'muted small', formatDate(tickToDate(r.tick))),
    el('p', `note ${youFought ? (youWon ? 'good' : 'warning') : 'muted'}`, verdict),
    el('div', 'table-wrap', table),
    r.notes.length ? el('ul', 'report-notes', ...r.notes.map((n) => el('li', undefined, n))) : null,
  );
  openDialog(`Battle at ${place}`, body, el('div', 'dialog-foot', button('Show on the map', () => {
    closeDialog();
    onShow(r.tile);
  }, 'btn')));
}

// ---------- Game over ----------

export function showGameOverDialog(realm: RealmState, tick: number, handlers: { onNewGame(): void }): void {
  const won = realm.status.phase === 'won';
  const you = realm.lords[PLAYER_ID];
  const held = realm.settlements.filter((s) => s.owner === PLAYER_ID).length;
  const d = tickToDate(tick);
  const stats = el('dl', 'facts');
  const rows: [string, string][] = [
    ['Date', formatDate(d)],
    ['Days played', String(d.totalDays)],
    ['Settlements held', `${held} of ${realm.settlements.length}`],
    ['Battles won / lost', `${you.stats.won} / ${you.stats.lost}`],
    ['Settlements captured', String(you.stats.captured)],
    ['Settlements founded', String(you.stats.founded)],
  ];
  for (const [k, v] of rows) stats.append(el('dt', undefined, k), el('dd', undefined, v));
  const body = el(
    'div',
    'dialog-body',
    el('p', `note ${won ? 'good' : 'warning'} big`, realm.status.reason),
    stats,
    el('p', 'muted small', 'You can keep watching this world, or start a new game.'),
  );
  openDialog(
    won ? 'Victory' : 'Defeat',
    body,
    el('div', 'dialog-foot', button('Keep watching', () => closeDialog(), 'btn'), button('New game', () => {
      closeDialog();
      handlers.onNewGame();
    }, 'btn btn-primary')),
    won ? 'dialog-victory' : 'dialog-defeat',
  );
}
