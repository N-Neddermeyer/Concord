// Integração com o Discord de verdade, só por caminhos oficiais:
// - vincular a conta: OAuth2 com o escopo `identify` (id, nome e avatar; o token é descartado);
// - contatos do Discord: adicionados à mão pelo ID do usuário. Com DISCORD_BOT_TOKEN, nome e avatar
//   vêm da API de bots (GET /users/{id}); sem ele, a pessoa digita o nome.
// A conversa em si acontece no próprio site do Discord, numa webview do app desktop.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DISCORD_AVATARS_DIR, discordAccountOf, privateUser, q, toDiscordContact } from './db.js';
import { dispatchToUser } from './gateway.js';

const env = process.env;
const API = (env.DISCORD_API ?? 'https://discord.com/api/v10').replace(/\/$/, '');
const AUTHORIZE_URL = env.DISCORD_AUTHORIZE_URL ?? 'https://discord.com/oauth2/authorize';
const CDN = (env.DISCORD_CDN ?? 'https://cdn.discordapp.com').replace(/\/$/, '');
const STATE_TTL = 10 * 60_000;
const MAX_CONTACTS = 200;
const DISCORD_ID = /^\d{17,20}$/;
const MAX_NAME = 32;

export const oauthConfigured = () => !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET);
const redirectUri = (req) => env.DISCORD_REDIRECT_URI ?? `${req.protocol}://${req.get('host')}/discord/callback`;

// state do OAuth -> { userId, redirect, expires }; vale uma vez só.
const pending = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

async function discordFetch(path, init = {}) {
  const res = await fetch(API + path, { ...init, signal: AbortSignal.timeout(10_000) });
  const body = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, body };
}

class RateLimited extends Error {
  constructor(seconds) {
    super('Limite de requisições do Discord.');
    this.retryAfter = Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
  }
}

// Dados públicos de um usuário do Discord pela API de bots: null sem token; { missing } se não existe.
async function fetchUser(id) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  const r = await discordFetch(`/users/${id}`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
  if (r.status === 404) return { missing: true };
  if (r.status === 429) throw new RateLimited(Number(r.body?.retry_after));
  if (!r.ok) throw new Error(`Discord respondeu ${r.status}.`);
  return { username: r.body.username, global_name: r.body.global_name ?? null, avatar: r.body.avatar ?? null };
}

// O mesmo, para as rotas: erros viram mensagens para quem usa o app.
async function lookupUser(id) {
  let found;
  try {
    found = await fetchUser(id);
  } catch {
    fail(502, 'Não foi possível consultar o Discord agora.');
  }
  if (found?.missing) fail(400, 'Usuário do Discord não encontrado. Confira o ID.');
  return found;
}

const sendContact = (userId, t, contact) => dispatchToUser(userId, t, contact);

// --- fotos de perfil guardadas no servidor ---
// A imagem do CDN do Discord é baixada uma vez e servida daqui (/discord-avatars/:id/:hash.png).
// Assim o contato aparece com a última foto conhecida mesmo sem falar com o Discord, e uma foto
// trocada lá só substitui a daqui depois que a nova foi baixada.
const AVATAR_HASH = /^(?:a_)?[0-9a-f]{32}$/;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const avatarExt = (hash) => (hash.startsWith('a_') ? 'gif' : 'png');
const avatarPath = (id, hash) => join(DISCORD_AVATARS_DIR, `${id}-${hash}.${avatarExt(hash)}`);
const downloads = new Map(); // arquivo -> promessa, para não baixar a mesma foto duas vezes ao mesmo tempo

function cacheAvatar(id, hash) {
  if (!DISCORD_ID.test(id) || !AVATAR_HASH.test(hash)) return Promise.resolve(false);
  const file = avatarPath(id, hash);
  if (existsSync(file)) return Promise.resolve(true);
  if (!downloads.has(file)) {
    const job = (async () => {
      try {
        const res = await fetch(`${CDN}/avatars/${id}/${hash}.${avatarExt(hash)}?size=128`, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok || !/^image\//.test(res.headers.get('content-type') ?? '')) return false;
        const bytes = Buffer.from(await res.arrayBuffer());
        if (!bytes.length || bytes.length > MAX_AVATAR_BYTES) return false;
        await mkdir(DISCORD_AVATARS_DIR, { recursive: true });
        const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
        await writeFile(tmp, bytes);
        await rename(tmp, file);
        return true;
      } catch {
        return false;
      } finally {
        downloads.delete(file);
      }
    })();
    downloads.set(file, job);
  }
  return downloads.get(file);
}

// Apaga as fotos antigas de um usuário do Discord que ninguém do app usa mais.
async function pruneAvatars(id) {
  const keep = new Set(q.discordAvatarsInUse.all(id).map((r) => avatarPath(id, r.avatar)));
  const files = await readdir(DISCORD_AVATARS_DIR).catch(() => []);
  for (const name of files) {
    const file = join(DISCORD_AVATARS_DIR, name);
    if (name.startsWith(`${id}-`) && !name.endsWith('.tmp') && !keep.has(file)) await unlink(file).catch(() => {});
  }
}

// Rota pública, como o CDN do Discord: só para fotos que algum contato ou conta vinculada usa.
export async function discordAvatar(req, res) {
  const { id } = req.params;
  const match = /^((?:a_)?[0-9a-f]{32})\.(png|gif)$/.exec(req.params.file);
  if (!DISCORD_ID.test(id) || !match || match[2] !== avatarExt(match[1])) return res.status(404).end();
  const hash = match[1];
  const file = avatarPath(id, hash);
  if (!existsSync(file) && !(q.discordAvatarKnown.get(id, hash) && (await cacheAvatar(id, hash)))) return res.status(404).end();
  res.set({
    'Content-Type': `image/${avatarExt(hash)}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'public, max-age=31536000, immutable', // o hash muda quando a foto muda
  });
  res.sendFile(file, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
}

// --- sincronização com o Discord (precisa de DISCORD_BOT_TOKEN) ---
// Nome e foto de todos os contatos são atualizados ao subir o servidor, a cada 6 horas e quando
// alguém abre a conversa (se faz mais de 30 minutos). Falhou? Fica o que estava.
const SYNC_EVERY = 6 * 60 * 60_000;
const SYNC_ON_OPEN_AFTER = 30 * 60_000;
const SYNC_PAUSE = 300; // entre um contato e outro, para respeitar os limites da API
const lastSync = new Map(); // id do Discord -> quando foi sincronizado
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function applyProfile(id, found) {
  const rows = q.discordContactsById.all(id);
  if (!rows.length) return;
  // Foto nova só entra depois de baixada; sem ela, cada contato fica com a foto que já tinha.
  const avatarOk = !found.avatar || (await cacheAvatar(id, found.avatar));
  q.syncDiscordContact.run(found.username, found.global_name, avatarOk ? 1 : 0, found.avatar, id);
  for (const row of rows) {
    const after = q.discordContact.get(row.user_id, id);
    if (after && (after.username !== row.username || after.global_name !== row.global_name || after.avatar !== row.avatar)) {
      sendContact(row.user_id, 'DISCORD_CONTACT_UPDATE', toDiscordContact(after));
    }
  }
  if (avatarOk) await pruneAvatars(id);
}

async function syncOne(id) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const found = await fetchUser(id);
      if (found && !found.missing) await applyProfile(id, found);
      lastSync.set(id, Date.now());
      return;
    } catch (err) {
      if (!(err instanceof RateLimited)) return; // Discord fora do ar: tenta na próxima rodada
      await sleep(err.retryAfter * 1000 + 250);
    }
  }
}

let syncing = null;
function syncAll() {
  syncing ??= (async () => {
    for (const { discord_id: id } of q.discordContactIds.all()) {
      await syncOne(id);
      await sleep(SYNC_PAUSE);
    }
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

function syncIfStale(id) {
  if (!env.DISCORD_BOT_TOKEN || Date.now() - (lastSync.get(id) ?? 0) < SYNC_ON_OPEN_AFTER) return;
  lastSync.set(id, Date.now()); // evita disparar duas vezes enquanto a primeira não termina
  syncOne(id).catch(() => {});
}

export function startDiscordSync() {
  if (!env.DISCORD_BOT_TOKEN) return;
  setTimeout(() => syncAll().catch(() => {}), 5_000).unref();
  setInterval(() => syncAll().catch(() => {}), SYNC_EVERY).unref();
}

export function registerDiscord(api) {
  // Início do OAuth2: devolve a URL de autorização do Discord.
  api.post('/users/@me/connections/discord/authorize', (req, res) => {
    if (!oauthConfigured()) fail(501, 'A integração com o Discord não está configurada no servidor (DISCORD_CLIENT_ID e DISCORD_CLIENT_SECRET).');
    const now = Date.now();
    for (const [key, value] of pending) if (value.expires < now) pending.delete(key);
    const state = randomBytes(24).toString('base64url');
    const redirect = redirectUri(req);
    pending.set(state, { userId: req.user.id, redirect, expires: now + STATE_TTL });
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      response_type: 'code',
      redirect_uri: redirect,
      scope: 'identify',
      state,
      prompt: 'consent',
    }).toString();
    res.json({ url: url.href });
  });

  api.delete('/users/@me/connections/discord', (req, res) => {
    q.setDiscordLink.run(null, null, null, null, req.user.id);
    dispatchToUser(req.user.id, 'USER_UPDATE', privateUser(q.userById.get(req.user.id)));
    res.status(204).end();
  });

  // --- contatos do Discord ---

  api.get('/users/@me/discord-contacts', (req, res) => {
    res.json(q.discordContactsOf.all(req.user.id).map(toDiscordContact));
  });

  api.post('/users/@me/discord-contacts', async (req, res, next) => {
    try {
      const id = String(req.body?.id ?? '').trim();
      if (!DISCORD_ID.test(id)) fail(400, 'Informe o ID do usuário no Discord (17 a 20 dígitos).');
      if (q.discordContact.get(req.user.id, id)) fail(400, 'Esse contato do Discord já está na sua lista.');
      if (req.user.discord_id === id) fail(400, 'Esse é o seu próprio Discord.');
      if (q.countDiscordContacts.get(req.user.id).n >= MAX_CONTACTS) fail(400, `Você já tem ${MAX_CONTACTS} contatos do Discord, o máximo.`);
      const name = cleanName(req.body?.name);
      const found = await lookupUser(id);
      if (!found && !name) fail(400, 'Informe um nome para o contato.');
      if (found?.avatar) await cacheAvatar(id, found.avatar); // falhou: a rota da foto tenta de novo
      q.insertDiscordContact.run(req.user.id, id, name, found?.username ?? null, found?.global_name ?? null, found?.avatar ?? null, new Date().toISOString());
      if (found) lastSync.set(id, Date.now());
      const contact = toDiscordContact(q.discordContact.get(req.user.id, id));
      sendContact(req.user.id, 'DISCORD_CONTACT_CREATE', contact);
      res.status(201).json(contact);
    } catch (err) {
      next(err);
    }
  });

  // name: apelido local; dm_channel_id: a DM aberta na webview; opened: marca como aberta agora;
  // sent: uma mensagem foi enviada agora (sobe o contato na lista de DMs, como as outras DMs);
  // refresh: busca nome e avatar de novo (com DISCORD_BOT_TOKEN).
  api.patch('/users/@me/discord-contacts/:discordId', async (req, res, next) => {
    try {
      const row = q.discordContact.get(req.user.id, req.params.discordId);
      if (!row) fail(404, 'Contato do Discord não encontrado.');
      const body = req.body ?? {};
      const next_ = { ...row };
      if (body.name !== undefined) next_.name = cleanName(body.name);
      if (body.dm_channel_id !== undefined) {
        if (body.dm_channel_id !== null && !DISCORD_ID.test(String(body.dm_channel_id))) fail(400, 'Canal inválido.');
        next_.dm_channel_id = body.dm_channel_id === null ? null : String(body.dm_channel_id);
      }
      if (body.opened) {
        next_.opened_at = new Date().toISOString();
        syncIfStale(row.discord_id); // em segundo plano; a lista atualiza sozinha se algo mudou
      }
      if (body.sent) next_.last_message_at = new Date().toISOString();
      if (body.refresh) {
        const found = await lookupUser(row.discord_id);
        if (found) {
          await applyProfile(row.discord_id, found); // vale para todas as contas que têm o contato
          lastSync.set(row.discord_id, Date.now());
          const fresh = q.discordContact.get(req.user.id, row.discord_id);
          if (fresh) Object.assign(next_, { username: fresh.username, global_name: fresh.global_name, avatar: fresh.avatar });
        }
      }
      if (!next_.name && !next_.username) fail(400, 'Informe um nome para o contato.');
      q.updateDiscordContact.run(next_.name, next_.username, next_.global_name, next_.avatar, next_.dm_channel_id, next_.opened_at, next_.last_message_at, req.user.id, row.discord_id);
      const contact = toDiscordContact(q.discordContact.get(req.user.id, row.discord_id));
      sendContact(req.user.id, 'DISCORD_CONTACT_UPDATE', contact);
      res.json(contact);
    } catch (err) {
      next(err);
    }
  });

  api.delete('/users/@me/discord-contacts/:discordId', (req, res) => {
    const row = q.discordContact.get(req.user.id, req.params.discordId);
    if (!row) fail(404, 'Contato do Discord não encontrado.');
    q.deleteDiscordContact.run(req.user.id, row.discord_id);
    sendContact(req.user.id, 'DISCORD_CONTACT_DELETE', { id: row.discord_id });
    res.status(204).end();
  });
}

function cleanName(raw) {
  if (raw === undefined || raw === null) return null;
  const name = String(raw).trim().slice(0, MAX_NAME);
  return name || null;
}

// Volta do Discord (rota pública: o navegador chega aqui sem o token do app).
export async function discordCallback(req, res) {
  const page = (title, text, status = 200) => {
    res.status(status).set({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'Cache-Control': 'no-store',
    }).end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<body style="margin:0;display:grid;place-items:center;height:100vh;background:#313338;color:#dbdee1;font:16px system-ui,sans-serif;text-align:center">
<div><h1 style="font-size:22px;color:#f2f3f5">${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p></div></body></html>`);
  };

  const state = String(req.query.state ?? '');
  const entry = pending.get(state);
  pending.delete(state);
  if (!entry || entry.expires < Date.now()) return page('Link expirado', 'Volte ao app e tente vincular de novo.', 400);
  if (req.query.error) return page('Vinculação cancelada', 'Nada foi alterado. Você pode fechar esta janela.');
  const code = String(req.query.code ?? '');
  if (!code) return page('Algo deu errado', 'O Discord não devolveu o código de autorização.', 400);

  try {
    const basic = Buffer.from(`${env.DISCORD_CLIENT_ID}:${env.DISCORD_CLIENT_SECRET}`).toString('base64');
    const token = await discordFetch('/oauth2/token', {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: entry.redirect }),
    });
    if (!token.ok || !token.body?.access_token) return page('Algo deu errado', 'O Discord recusou a autorização. Tente de novo.', 502);
    const me = await discordFetch('/users/@me', { headers: { Authorization: `Bearer ${token.body.access_token}` } });
    // Só precisávamos do perfil: o token é revogado na hora.
    await discordFetch('/oauth2/token/revoke', {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: token.body.access_token, token_type_hint: 'access_token' }),
    }).catch(() => {});
    if (!me.ok || !DISCORD_ID.test(String(me.body?.id ?? ''))) return page('Algo deu errado', 'Não foi possível ler o seu perfil do Discord.', 502);

    const user = q.userById.get(entry.userId);
    if (!user || user.deleted) return page('Conta não encontrada', 'Entre no app de novo e tente outra vez.', 400);
    const other = q.userByDiscord.get(me.body.id);
    if (other && other.id !== user.id) return page('Conta já vinculada', 'Essa conta do Discord já está vinculada a outra conta do app.', 409);
    q.setDiscordLink.run(me.body.id, me.body.username, me.body.global_name ?? null, me.body.avatar ?? null, user.id);
    q.deleteDiscordContact.run(user.id, me.body.id); // não faz sentido ter a si mesmo como contato
    dispatchToUser(user.id, 'USER_UPDATE', privateUser(q.userById.get(user.id)));
    const account = discordAccountOf(q.userById.get(user.id));
    return page('Conta do Discord vinculada', `Vinculada como @${account.username}. Você já pode fechar esta janela.`);
  } catch {
    return page('Algo deu errado', 'Não foi possível falar com o Discord agora. Tente de novo.', 502);
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
