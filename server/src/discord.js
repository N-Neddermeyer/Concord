// Integração com o Discord de verdade, só por caminhos oficiais:
// - vincular a conta: OAuth2 com o escopo `identify` (id, nome e avatar; o token é descartado);
// - contatos do Discord: adicionados à mão pelo ID do usuário. Com DISCORD_BOT_TOKEN, nome e avatar
//   vêm da API de bots (GET /users/{id}); sem ele, a pessoa digita o nome.
// A conversa em si acontece no próprio site do Discord, numa webview do app desktop.
import { randomBytes } from 'node:crypto';
import { discordAccountOf, privateUser, q, toDiscordContact } from './db.js';
import { dispatchToUser } from './gateway.js';

const env = process.env;
const API = (env.DISCORD_API ?? 'https://discord.com/api/v10').replace(/\/$/, '');
const AUTHORIZE_URL = env.DISCORD_AUTHORIZE_URL ?? 'https://discord.com/oauth2/authorize';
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

// Dados públicos de um usuário do Discord pela API de bots (null sem token ou se não existir).
async function lookupUser(id) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  const r = await discordFetch(`/users/${id}`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
  if (r.status === 404) fail(400, 'Usuário do Discord não encontrado. Confira o ID.');
  if (!r.ok) fail(502, 'Não foi possível consultar o Discord agora.');
  return { username: r.body.username, global_name: r.body.global_name ?? null, avatar: r.body.avatar ?? null };
}

const sendContact = (userId, t, contact) => dispatchToUser(userId, t, contact);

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
      q.insertDiscordContact.run(req.user.id, id, name, found?.username ?? null, found?.global_name ?? null, found?.avatar ?? null, new Date().toISOString());
      const contact = toDiscordContact(q.discordContact.get(req.user.id, id));
      sendContact(req.user.id, 'DISCORD_CONTACT_CREATE', contact);
      res.status(201).json(contact);
    } catch (err) {
      next(err);
    }
  });

  // name: apelido local; dm_channel_id: a DM aberta na webview; opened: marca como aberta agora
  // (ordena a lista de DMs); refresh: busca nome e avatar de novo (com DISCORD_BOT_TOKEN).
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
      if (body.opened) next_.opened_at = new Date().toISOString();
      if (body.refresh) {
        const found = await lookupUser(row.discord_id);
        if (found) Object.assign(next_, found);
      }
      if (!next_.name && !next_.username) fail(400, 'Informe um nome para o contato.');
      q.updateDiscordContact.run(next_.name, next_.username, next_.global_name, next_.avatar, next_.dm_channel_id, next_.opened_at, req.user.id, row.discord_id);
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
