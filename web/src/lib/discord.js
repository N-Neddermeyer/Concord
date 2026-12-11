// Contatos do Discord de verdade: aparecem junto dos amigos e das DMs; a conversa abre o site do
// Discord (webview do app desktop). Na navegação, a "DM" de um contato é a chave "discord:<id>".
import { api } from './api.js';
import { showError } from './dialogs.js';
import { HOME, dispatch, getState, navigate } from './store.js';
import { native } from './native.js';

export const DISCORD_PREFIX = 'discord:';
export const discordKey = (id) => DISCORD_PREFIX + id;
export const isDiscordKey = (key) => typeof key === 'string' && key.startsWith(DISCORD_PREFIX);
export const discordIdOf = (key) => (isDiscordKey(key) ? key.slice(DISCORD_PREFIX.length) : null);

// Ponte do desktop (null no navegador).
export const discordNative = native?.discord ?? null;

const COLORS = ['#5865f2', '#757e8a', '#3ba55c', '#faa61a', '#ed4245', '#eb459e'];

// Foto do Discord guardada no servidor do app (ele a baixa do CDN do Discord uma vez), para o
// contato aparecer com a última foto conhecida mesmo sem a webview aberta ou sem falar com o Discord.
// Sem foto, a cor padrão do Discord pelo id (como os avatares padrão).
export function discordAvatarUrl(id, hash) {
  if (!hash) return null;
  const ext = hash.startsWith('a_') ? 'gif' : 'png';
  return `/discord-avatars/${id}/${hash}.${ext}`;
}

export const contactName = (c) => c.name || c.global_name || c.username || c.id;

// O contato no formato de "usuário" que Avatar e as listas já entendem.
export const contactAsUser = (c) => ({
  id: discordKey(c.id),
  username: c.username ?? c.name ?? c.id,
  global_name: contactName(c),
  avatar: discordAvatarUrl(c.id, c.avatar),
  color: COLORS[Number(BigInt(c.id) >> 22n) % COLORS.length],
});

// Onde a conversa abre: a DM conhecida ou, na primeira vez, o perfil (com "Enviar mensagem").
export const contactUrl = (c) => (c.dm_channel_id
  ? `https://discord.com/channels/@me/${c.dm_channel_id}`
  : `https://discord.com/users/${c.id}`);

// Momento para ordenar a lista de DMs, como as outras DMs: a última mensagem enviada (ou quando o
// contato foi adicionado). Só abrir a conversa não muda a posição.
export const contactTime = (c) => Date.parse(c.last_message_at ?? c.created_at) || 0;

const call = (promise) => promise.catch((e) => {
  showError(e.message);
  return null;
});

export function openDiscordContact(id) {
  navigate(HOME, discordKey(id));
  api(`/users/@me/discord-contacts/${id}`, { method: 'PATCH', body: { opened: true } }).catch(() => {});
}

export const addDiscordContact = (id, name) =>
  api('/users/@me/discord-contacts', { method: 'POST', body: { id: id.trim(), ...(name?.trim() && { name: name.trim() }) } });

export const renameDiscordContact = (id, name) =>
  call(api(`/users/@me/discord-contacts/${id}`, { method: 'PATCH', body: { name } }));

export const refreshDiscordContact = (id) =>
  call(api(`/users/@me/discord-contacts/${id}`, { method: 'PATCH', body: { refresh: true } }));

export function removeDiscordContact(id) {
  const key = discordKey(id);
  if (getState().nav.channels[HOME] === key) navigate(HOME, null);
  return call(api(`/users/@me/discord-contacts/${id}`, { method: 'DELETE' }));
}

// A webview abriu uma DM: guarda o canal para abrir direto da próxima vez.
export function rememberDm(id, url) {
  const match = /^https:\/\/(?:\w+\.)?discord\.com\/channels\/@me\/(\d{17,20})(?:[/?#]|$)/.exec(url);
  const contact = getState().discordContacts[id];
  if (!match || !contact || contact.dm_channel_id) return;
  api(`/users/@me/discord-contacts/${id}`, { method: 'PATCH', body: { dm_channel_id: match[1] } }).catch(() => {});
}

// A webview enviou uma mensagem no canal channelId: sobe o contato dessa DM para o topo da lista.
// Se a DM ainda não é conhecida (primeira mensagem), vale para o contato aberto que não tem DM.
export function markSent(channelId, openId) {
  const contacts = getState().discordContacts;
  const open = contacts[openId];
  const contact = Object.values(contacts).find((c) => c.dm_channel_id === channelId)
    ?? (open && !open.dm_channel_id ? open : null);
  if (!contact) return;
  const body = { sent: true, ...(!contact.dm_channel_id && { dm_channel_id: channelId }) };
  api(`/users/@me/discord-contacts/${contact.id}`, { method: 'PATCH', body }).catch(() => {});
}

export const closeDiscordDm = (id) => dispatch({ type: 'CLOSE_DM', d: discordKey(id) });

// --- conta vinculada ---

export async function linkDiscord() {
  const { url } = await api('/users/@me/connections/discord/authorize', { method: 'POST' });
  if (discordNative) return discordNative.authorize(url); // janela do app, na sessão da webview
  window.open(url, '_blank', 'noopener');
  return true;
}

export const unlinkDiscord = () => call(api('/users/@me/connections/discord', { method: 'DELETE' }));
