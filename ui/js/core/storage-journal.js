import { api } from './api.js';
import { t } from '../i18n.js';
import { uid } from './format.js';

const directory = '.tela/transactions';
const journalName = /^(tx_[a-z0-9]{8})\.json$/;
const backupName = /^(tx_[a-z0-9]{8})-\d+\.backup$/;
const manifest = (id) => `${directory}/${id}.json`;
const persist = (id, state) => api.writeText(manifest(id), JSON.stringify(state) + '\n');
let recoveryRequired = false;

export function assertStorageReady() {
  if (recoveryRequired) throw new Error(t('Reabra o workspace para recuperar a operação de arquivos.'));
}

async function clear(id) {
  const entries = await api.list(directory);
  for (const { name, is_dir } of entries) {
    if (!is_dir && backupName.exec(name)?.[1] === id) await api.removeFile(`${directory}/${name}`);
  }
  await api.removeFile(manifest(id));
}

// Await every write in a batch before starting rollback.
async function batches(items, task) {
  const width = 8;
  for (let i = 0; i < items.length; i += width) {
    const results = await Promise.allSettled(items.slice(i, i + width).map((item) => task(item)));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}

async function undo(step, id) {
  if (step.op === 'removeBatch' && Array.isArray(step.paths) && step.paths.every((path) => typeof path === 'string')) {
    return batches(step.paths, (path) => api.removeFile(path));
  }
  if (step.op === 'remove') return api.removeFile(step.path);
  if (step.op === 'restore' && Number.isSafeInteger(step.index) && step.index >= 0) {
    return api.copyFile(`${directory}/${id}-${step.index}.backup`, step.path);
  }
  if (step.op !== 'rename') throw new Error(t('Operação desconhecida no diário de arquivos.'));
  const [from, to] = await Promise.all([api.stat(step.from), api.stat(step.to)]);
  if (from && !to) return; // A etapa original ainda não havia sido executada, ou já foi revertida.
  if (!from && to) return api.rename(step.to, step.from);
  throw new Error(t('Os caminhos da operação interrompida precisam ser verificados: {from} e {to}', { from: step.from, to: step.to }));
}

async function rollback(id, state) {
  while (state.steps.length) {
    await undo(state.steps.at(-1), id);
    state.steps.pop();
    await persist(id, state);
  }
  if (/^\.trash\/objetos_[a-z0-9]{8}$/.test(state.trash || '') && await api.stat(state.trash)) {
    await api.purgeTrash(state.trash);
  }
}

export async function recoverStorage() {
  recoveryRequired = false;
  if (!await api.stat(directory)) return;
  const entries = await api.list(directory);
  const active = new Set();
  for (const { name, is_dir } of entries) {
    const id = !is_dir && journalName.exec(name)?.[1];
    if (!id) continue;
    active.add(id);
    const state = JSON.parse(await api.readText(manifest(id)));
    if (state?.version !== 1 || typeof state.committed !== 'boolean' || !Array.isArray(state.steps)) {
      throw new Error(t('Diário de arquivos inválido: {name}', { name }));
    }
    if (!state.committed) await rollback(id, state);
    await clear(id);
  }
  for (const { name, is_dir } of entries) {
    const id = !is_dir && backupName.exec(name)?.[1];
    if (id && !active.has(id)) await api.removeFile(`${directory}/${name}`);
  }
}

export async function storageTransaction(run, { trash, log = console.error } = {}) {
  assertStorageReady();
  const id = uid('tx');
  const state = { version: 1, committed: false, steps: [], trash };
  let started = false;
  let nextBackup = 0;
  async function protect(step) {
    state.steps.push(step);
    try { await persist(id, state); }
    catch (error) { state.steps.pop(); throw error; }
    started = true;
  }
  async function backup(path) {
    const index = nextBackup++;
    await api.copyFile(path, `${directory}/${id}-${index}.backup`);
    await protect({ op: 'restore', path, index });
  }
  async function create(path, operation) {
    if (await api.stat(path)) throw new Error(t('O arquivo já existe: {path}', { path }));
    await protect({ op: 'remove', path });
    await operation();
  }
  const tx = {
    async rename(from, to) {
      if (!await api.stat(from) || await api.stat(to)) throw new Error(t('Não foi possível mover: {from}', { from }));
      await protect({ op: 'rename', from, to });
      await api.rename(from, to);
    },
    async write(path, text, previous) {
      await backup(path);
      try { await api.writeText(path, text, previous); }
      catch (error) {
        // A rejected conditional write must not roll back another writer's revision.
        if (previous !== undefined && await api.readText(path) !== text) state.steps.pop();
        throw error;
      }
    },
    async remove(path) {
      if (!await api.stat(path)) return;
      await backup(path);
      await api.removeFile(path);
    },
    async createAll(entries) {
      if (!entries.length) return;
      const paths = entries.map(({ path }) => path);
      if (new Set(paths.map((path) => path.toLowerCase())).size !== paths.length) {
        throw new Error(t('Não foi possível criar arquivos duplicados.'));
      }
      await batches(paths, async (path) => {
        if (await api.stat(path)) throw new Error(t('O arquivo já existe: {path}', { path }));
      });
      await protect({ op: 'removeBatch', paths });
      await batches(entries, ({ path, text, data }) =>
        text === undefined ? api.writeB64(path, data) : api.writeText(path, text));
    },
    create: (path, text) => create(path, () => api.writeText(path, text)),
    copy: (from, path) => create(path, () => api.copyFile(from, path)),
  };
  try {
    await persist(id, state);
    started = true;
    const result = await run(tx);
    if (started) await persist(id, { ...state, committed: true });
    if (started) await clear(id).catch(log);
    return result;
  } catch (error) {
    try {
      if (started) await rollback(id, state);
      if (await api.stat(directory)) await clear(id);
    } catch (failure) { recoveryRequired = true; log(failure); }
    throw error;
  }
}
