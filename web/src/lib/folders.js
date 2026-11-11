import { api } from './api.js';
import { showError } from './dialogs.js';
import { dispatch, getState } from './store.js';

// Pastas de servidores na barra, como guild_folders no Discord. A barra é uma lista de entradas:
// { folder: null, ids: [id] } para um servidor solto ou { folder, ids } para uma pasta, cuja
// posição é a do primeiro servidor dela em guildOrder.

export const DEFAULT_FOLDER_COLOR = 0x5865f2;
export const FOLDER_COLORS = [
  0x1abc9c, 0x2ecc71, 0x3498db, 0x9b59b6, 0xe91e63, 0xf1c40f, 0xe67e22, 0xe74c3c, 0x95a5a6, 0x607d8b,
];
export const folderColor = (folder) => `#${(folder.color ?? DEFAULT_FOLDER_COLOR).toString(16).padStart(6, '0')}`;

export function barEntries(order, folders) {
  const known = new Set(order);
  const folderOf = new Map();
  for (const f of folders) for (const id of f.guild_ids) if (!folderOf.has(id)) folderOf.set(id, f);
  const placed = new Set();
  const entries = [];
  for (const id of order) {
    if (placed.has(id)) continue;
    const folder = folderOf.get(id);
    const ids = folder ? folder.guild_ids.filter((g) => known.has(g) && folderOf.get(g) === folder) : [id];
    for (const g of ids) placed.add(g);
    entries.push({ folder: folder ?? null, ids });
  }
  return entries;
}

const newFolderId = () => `${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;

// drag: { kind: 'guild' | 'folder', id }. target: { kind, id, where: 'before' | 'after' | 'into' }.
// Soltar um servidor no meio de outro cria uma pasta (ou entra na pasta dele); antes/depois de
// um servidor dentro de uma pasta aberta, fica nela.
export function moveInBar(entries, drag, target) {
  const list = entries.map((e) => ({ ...e, ids: [...e.ids] }));
  let moving;
  if (drag.kind === 'folder') {
    moving = list.splice(list.findIndex((e) => e.folder?.id === drag.id), 1)[0];
  } else {
    for (const e of list) e.ids = e.ids.filter((id) => id !== drag.id);
    moving = { folder: null, ids: [drag.id] };
  }

  const index = target.kind === 'folder'
    ? list.findIndex((e) => e.folder?.id === target.id)
    : list.findIndex((e) => e.ids.includes(target.id));
  if (index < 0) return null;
  const entry = list[index];
  const insertTopLevel = () => list.splice(index + (target.where === 'after' ? 1 : 0), 0, moving);

  if (drag.kind === 'folder') insertTopLevel();
  else if (target.kind === 'folder') {
    if (target.where === 'into') entry.ids.push(drag.id);
    else insertTopLevel();
  } else if (entry.folder) {
    entry.ids.splice(entry.ids.indexOf(target.id) + (target.where === 'before' ? 0 : 1), 0, drag.id);
  } else if (target.where === 'into') {
    list[index] = { folder: { id: newFolderId(), name: null, color: null }, ids: [target.id, drag.id] };
  } else insertTopLevel();

  return list.filter((e) => e.ids.length);
}

// Aplica na hora e salva na conta (o servidor confirma com USER_SETTINGS_UPDATE).
export function saveBar(entries) {
  const positions = entries.flatMap((e) => e.ids);
  const folders = entries.filter((e) => e.folder).map((e) => ({ ...e.folder, guild_ids: e.ids }));
  dispatch({ type: 'GUILD_ORDER', d: positions });
  dispatch({ type: 'GUILD_FOLDERS', d: folders });
  api('/users/@me/settings', { method: 'PATCH', body: { guild_positions: positions, guild_folders: folders } })
    .catch((err) => showError(err.message));
}

const currentEntries = () => {
  const s = getState();
  return barEntries(s.guildOrder, s.guildFolders);
};

export function updateFolder(id, changes) {
  saveBar(currentEntries().map((e) => (e.folder?.id === id ? { ...e, folder: { ...e.folder, ...changes } } : e)));
}

// Desfaz a pasta: os servidores voltam soltos para a barra, no mesmo lugar.
export function ungroupFolder(id) {
  saveBar(currentEntries().flatMap((e) => (e.folder?.id === id ? e.ids.map((g) => ({ folder: null, ids: [g] })) : [e])));
}
