import { api } from './api.js';
import { bus } from './bus.js';
import { t } from '../i18n.js';
import { nowParts, toast } from './util.js';
import { isSyncedPath } from './groups.js';
import * as W from './workspace.js';

const file = '.tela/activity.json';
const data = { recent: [], favorites: [], days: {}, notifications: [] };
const pages = new Map();
let writes = Promise.resolve();
let lastVisit, indexed = false, refreshNumber = 0, timer, day, audio, nativeWake;
const startedAt = Date.now();
const dateFormatter = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export const alarmDate = (card) => Date.parse(card.props.alarmAt || '');
const dayFormatter = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });
export const dateLabel = (value, dateOnly = false) => (dateOnly ? dayFormatter : dateFormatter).format(value);

const alarmKey = (entry) => JSON.stringify([entry.cardId, entry.at]);

function save() {
  const snapshot = JSON.stringify(data);
  writes = writes.catch(() => {}).then(() => api.writeText(file, snapshot));
  writes.catch((error) => W.log('error', 'Falha ao salvar atividade: ' + (error.message || error)));
  return writes;
}

export function flushActivity() { return writes.catch(() => {}); }
export const activityState = () => data;
export const activityPage = (id) => pages.get(id);
export const activityPageAt = (path) => {
  const key = W.boardDir(path);
  return [...pages.values()].find((page) => W.boardDir(page.path) === key);
};
export const isFavorite = (id) => data.favorites.includes(id);
export const alarmSource = (id) => [...pages.values()].find((page) => page.alarms.some((alarm) => alarm.cardId === id));
export function activityAlarms() {
  const delivered = new Set(data.notifications.map((note) => note.key));
  return [...pages.values()].flatMap((page) => page.alarms)
    .filter((entry) => !delivered.has(alarmKey(entry)))
    .sort((a, b) => a.at - b.at);
}

export function toggleFavorite(id) {
  if (typeof id !== 'string' || !id) return;
  data.favorites = data.favorites.includes(id)
    ? data.favorites.filter((item) => item !== id) : [id, ...data.favorites];
  save();
  bus.emit('activity:changed');
}

export function moveFavorite(id, target, after = false) {
  if (id === target || !isFavorite(id) || !isFavorite(target)) return;
  const next = data.favorites.filter((page) => page !== id);
  next.splice(next.indexOf(target) + Number(after), 0, id);
  if (next.every((page, index) => page === data.favorites[index])) return;
  data.favorites = next;
  save();
  bus.emit('activity:changed');
}

export function readNotifications(key) {
  let changed = false;
  for (const entry of data.notifications) {
    if (!entry.read && (!key || entry.key === key)) {
      entry.read = true;
      changed = true;
    }
  }
  if (changed) {
    save();
    bus.emit('activity:changed');
  }
}

function recordDay() {
  const key = nowParts().date;
  data.days[key] = (data.days[key] || 0) + 1;
  save();
}

function indexPage(board, path, target = pages) {
  if (!board?.id || isSyncedPath(path)) return;
  const alarms = [];
  for (const card of board.cards) {
    if (card.type !== 'alarm') continue;
    const at = alarmDate(card);
    if (Number.isFinite(at)) alarms.push({
      cardId: card.id, pageId: board.id, at, dateOnly: Boolean(card.props.alarmDay && !card.props.alarmClock), audible: card.props.alarmMode !== 'reminder',
      label: card.body.trim() || t('Alarme sem título'), pageTitle: board.title,
    });
  }
  target.set(board.id, { id: board.id, title: board.title, path: [...path], alarms });
}

function indexActive() {
  if (!W.ws.syncedDraft) indexPage(W.ws.board, W.ws.path);
}

async function refresh() {
  const sequence = ++refreshNumber;
  indexed = false;
  const boards = await W.listBoards({ includeCards: true });
  if (sequence !== refreshNumber) return;
  pages.clear();
  for (const board of boards) indexPage(board, board.path);
  indexActive();
  indexed = true;
  tick();
  bus.emit('activity:changed');
}

function prepareAudio() {
  if (!globalThis.AudioContext) return;
  audio ||= new AudioContext();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
}

let mcpClip;
export async function signalMcp() {
  if (!W.ws.settings.mcpSound) return;
  return signal(true, true);
}

async function signal(audible, mcp = false) {
  try {
    if (api.signalActivity && await api.signalActivity(audible, mcp)) return;
  } catch (error) {
    W.log('warn', 'Falha ao emitir notificação: ' + (error.message || error));
  }
  if (mcp) {
    if (!W.ws.settings.mcpSound) return;
    mcpClip ||= new Audio(new URL('../../data/sfxmint-feedback-success-68.wav', import.meta.url).href);
    if (mcpClip.paused) await mcpClip.play();
    return;
  }
  if (!audible || audio?.state !== 'running') return;
  const start = audio.currentTime;
  const tones = [660, 880, 660];
  tones.forEach((frequency, i) => {
    const at = start + i * .22;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(.0001, at);
    gain.gain.exponentialRampToValueAtTime(.18, at + .025);
    gain.gain.exponentialRampToValueAtTime(.0001, at + .16);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + .17);
  });
}

function scheduleTick(delay, alarmPending = false) {
  timer = setTimeout(tick, delay);
  if (!alarmPending || !api.waitActivity) return;
  const target = Date.now() + delay;
  if (nativeWake !== undefined && nativeWake <= target + 100) return;
  nativeWake = target;
  api.waitActivity(delay).then(() => {
    if (nativeWake === target) {
      nativeWake = undefined;
      tick();
    }
  }).catch(() => { if (nativeWake === target) nativeWake = undefined; });
}

function tick() {
  clearTimeout(timer);
  const now = Date.now();
  const today = nowParts().date;
  if (today !== day) {
    day = today;
    bus.emit('activity:changed');
  }
  if (!indexed || W.ws.objectBusy) {
    scheduleTick(30_000);
    return;
  }
  const alarms = activityAlarms();
  const due = alarms.filter((entry) => entry.at <= now);
  if (due.length) {
    const emitted = new Set();
    for (const entry of due) {
      const key = alarmKey(entry);
      if (emitted.has(key)) continue;
      emitted.add(key);
      data.notifications.unshift({ ...entry, key, time: now, read: false });
    }
    save();
    bus.emit('activity:changed');
    const latest = due.at(-1);
    toast(emitted.size > 1 ? emitted.size + ' novos avisos' :
      (latest.audible ? 'Alarme · ' : 'Lembrete · ') + latest.label, 'info', 8000);
    signal(due.some((entry) => entry.audible && entry.at >= startedAt));
  }
  const next = alarms.find((entry) => entry.at > now);
  scheduleTick(next ? Math.min(30_000, Math.max(5, next.at - now)) : 30_000, Boolean(next));
}

export async function initActivity() {
  try {
    if (await api.stat(file)) {
      const saved = JSON.parse(await api.readText(file));
      for (const key of ['recent', 'favorites']) {
        if (Array.isArray(saved[key])) data[key] = [...new Set(saved[key].filter((id) => typeof id === 'string' && id))];
      }
      if (saved.days && typeof saved.days === 'object') {
        data.days = Object.fromEntries(Object.entries(saved.days).filter(([date, count]) =>
          /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isSafeInteger(count) && count > 0));
      }
      if (Array.isArray(saved.notifications)) {
        data.notifications = saved.notifications.filter((note) => note && typeof note.key === 'string'
          && typeof note.label === 'string' && Number.isFinite(note.at));
      }
    }
  } catch (error) {
    W.log('warn', 'Falha ao ler atividade: ' + (error.message || error));
  }

  const update = () => {
    indexActive();
    tick();
    bus.emit('activity:changed');
  };
  bus.on('board:opened', (board) => {
    if (W.ws.syncedDraft || !board.id) return;
    const reordered = data.recent[0] !== board.id;
    if (reordered) data.recent = [board.id, ...data.recent.filter((other) => other !== board.id)].slice(0, 30);
    if (board.id !== lastVisit) {
      lastVisit = board.id;
      recordDay();
    } else if (reordered) save();
    update();
  });
  bus.on('board:changed', ({ reason }) => {
    if (reason === 'content-size' || W.ws.syncedDraft) return;
    if (reason === 'commit' || reason === 'history') recordDay();
    update();
  });
  bus.on('board:titled', update);
  bus.on('board:background-edit', ({ board, path }) => {
    indexPage(board, path);
    tick();
    bus.emit('activity:changed');
  });
  bus.on('objects:changed', refresh);
  bus.on('objects:busy', (busy) => { if (!busy) tick(); });
  window.addEventListener('focus', tick);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  if (!api.signalActivity || !navigator.userAgent.includes('Windows')) {
    document.addEventListener('pointerdown', prepareAudio, { once: true });
    document.addEventListener('keydown', prepareAudio, { once: true });
  }
  refresh();
}

