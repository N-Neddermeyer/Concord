import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns';
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA_DIR } from './db.js';

// Prévias de links (embeds), como no Discord: o servidor abre cada link de uma mensagem, lê as
// tags Open Graph da página (ou vê que o link é uma imagem) e guarda o resultado na mensagem.
// As imagens das prévias passam pelo próprio servidor (/embed-media), para os clientes não se
// conectarem a sites de terceiros.
//
// O servidor só acessa endereços públicos da internet: nada de rede local, localhost, link-local
// etc. O endereço é conferido depois do DNS e a conexão vai para esse mesmo IP (sem DNS de novo),
// e cada redirecionamento é conferido outra vez. LINK_PREVIEWS=0 desliga tudo.

export const previewsEnabled = process.env.LINK_PREVIEWS !== '0';

const MAX_LINKS = 5; // por mensagem, como no Discord
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;
const MAX_HTML = 512 * 1024;
const MAX_PROBE = 64 * 1024; // começo de uma imagem, para ler largura e altura
const MAX_MEDIA = 10 * 1024 * 1024;
const MAX_PARALLEL = 4;
const CACHE_MS = 30 * 60 * 1000;
const CACHE_SIZE = 500;
const USER_AGENT = 'Mozilla/5.0 (compatible; CloneLinkPreview/1.0)';
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|avif)$/;

// --- quais endereços podem ser acessados ---

const blockedV4 = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blockedV4.addSubnet(address, prefix, 'ipv4');

// IPv6: só unicast global (2000::/3), sem documentação, Teredo e 6to4 (que embutem IPv4).
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new net.BlockList();
for (const [address, prefix] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]) blockedV6.addSubnet(address, prefix, 'ipv6');

export function isPublicAddress(ip) {
  if (net.isIPv4(ip)) return !blockedV4.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return false;
  const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicAddress(mapped[1]);
  return globalV6.check(ip, 'ipv6') && !blockedV6.check(ip, 'ipv6');
}

const blocked = () => Object.assign(new Error('Endereço não permitido.'), { code: 'EBLOCKED' });

// lookup do http.request: resolve o nome e só deixa conectar se todos os IPs forem públicos.
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true, family: options.family || 0 }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) return callback(blocked());
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

// URL que o servidor aceita abrir: http(s), sem usuário/senha e, se for IP, IP público.
export function parsePublicUrl(raw, base) {
  let url;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) return null;
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return null;
  url.hash = '';
  return url;
}

// --- requisições ---

function request(url, { accept, signal, compressed }) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'GET',
      agent: false,
      lookup: safeLookup,
      signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept,
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        ...(compressed && { 'Accept-Encoding': 'gzip, deflate, br' }),
      },
    }, resolve);
    req.on('error', reject);
    req.end();
  });
}

// Abre o link seguindo redirecionamentos (cada destino é conferido de novo).
async function open(raw, options) {
  let url = parsePublicUrl(raw);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    const res = await request(url, options);
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      url = parsePublicUrl(res.headers.location, url);
      continue;
    }
    return { res, url };
  }
  throw blocked();
}

// Lê no máximo `max` bytes do corpo (já descompactado).
async function readBody(res, max) {
  const encoding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
  const decoders = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };
  if (encoding && encoding !== 'identity' && !decoders[encoding]) {
    res.destroy();
    return Buffer.alloc(0);
  }
  const stream = encoding && encoding !== 'identity' ? res.pipe(decoders[encoding]()) : res;
  stream.on('error', () => {});
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= max) break;
    }
  } catch {
    // corpo cortado no meio: usa o que chegou
  }
  res.destroy();
  return Buffer.concat(chunks).subarray(0, max);
}

const contentType = (res) => String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();

// Poucas buscas ao mesmo tempo, para uma mensagem cheia de links não ocupar o servidor.
let running = 0;
const waiting = [];
async function limited(fn) {
  if (running >= MAX_PARALLEL) await new Promise((resolve) => waiting.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

// --- imagens ---

// Largura e altura lidas do cabeçalho de PNG, GIF, WebP ou JPEG.
export function imageSize(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 10 && buf.toString('latin1', 0, 4) === 'GIF8') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buf.toString('latin1', 12, 16);
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const b = buf.subarray(21, 25);
      return { width: 1 + (b[0] | ((b[1] & 0x3f) << 8)), height: 1 + ((b[1] >> 6) | (b[2] << 2) | ((b[3] & 0xf) << 10)) };
    }
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length && buf[i] === 0xff) {
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

// Tipo real da imagem pelos primeiros bytes (para não confiar no que o cliente declarou).
export function sniffImage(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buf.length >= 6 && buf.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

// Endereço da imagem pelo proxy, assinado: o servidor só repassa imagens que ele mesmo citou.
const secretFile = path.join(DATA_DIR, 'media-secret');
const secret = (() => {
  try {
    return readFileSync(secretFile, 'utf8').trim();
  } catch {
    const value = randomBytes(32).toString('hex');
    writeFileSync(secretFile, value, { mode: 0o600 });
    return value;
  }
})();
const sign = (url) => createHmac('sha256', secret).update(url).digest('base64url').slice(0, 32);
export const proxyUrl = (url) => `/embed-media?url=${encodeURIComponent(url)}&s=${sign(url)}`;

function validSignature(url, signature) {
  const expected = Buffer.from(sign(url));
  const given = Buffer.from(String(signature ?? ''));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function probeImage(raw) {
  try {
    const { res, url } = await open(raw, { accept: 'image/*', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const type = contentType(res);
    if (res.statusCode !== 200 || !IMAGE_TYPES.test(type)) {
      res.destroy();
      return null;
    }
    const size = imageSize(await readBody(res, MAX_PROBE));
    return { url: url.href, proxy_url: proxyUrl(url.href), ...(size && size.width && size.height && size) };
  } catch {
    return null;
  }
}

// --- páginas ---

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (text) => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
  const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

function attributes(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  return out;
}

function decodeHtml(buf, res) {
  const head = buf.subarray(0, 2048).toString('latin1');
  const charset = String(res.headers['content-type'] ?? '').match(/charset=["']?([\w-]+)/i)?.[1]
    ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]
    ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

function clip(text, max, { lines = false } = {}) {
  if (!text) return undefined;
  let value = decodeEntities(text).replace(/\r/g, '');
  value = lines ? value.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : value.replace(/\s+/g, ' ').trim();
  if (!value) return undefined;
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function readMeta(html) {
  const head = html.split(/<\/head>|<body[\s>]/i)[0];
  const meta = {};
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag);
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop ?? '').toLowerCase();
    if (key && attrs.content !== undefined && !(key in meta)) meta[key] = attrs.content;
  }
  meta.$title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  return meta;
}

async function pageEmbed(link, res, finalUrl) {
  const meta = readMeta(decodeHtml(await readBody(res, MAX_HTML), res));
  const title = clip(meta['og:title'] ?? meta['twitter:title'] ?? meta.$title, 256);
  const description = clip(meta['og:description'] ?? meta['twitter:description'] ?? meta.description, 350, { lines: true });
  const site = clip(meta['og:site_name'], 256);
  const imageRaw = decodeEntities(meta['og:image:secure_url'] ?? meta['og:image'] ?? meta['og:image:url'] ?? meta['twitter:image'] ?? meta['twitter:image:src'] ?? '');
  const imageUrl = imageRaw && parsePublicUrl(imageRaw, finalUrl);
  if (!title && !description && !imageUrl) return null;

  const type = meta['og:type'] ?? '';
  const embed = { type: type.startsWith('video') ? 'video' : type === 'article' ? 'article' : 'link', url: link };
  if (title) embed.title = title;
  if (description) embed.description = description;
  if (site) embed.provider = { name: site };
  const color = meta['theme-color']?.trim().match(/^#([\da-f]{6})$/i);
  if (color) embed.color = parseInt(color[1], 16);
  if (imageUrl) {
    const image = await probeImage(imageUrl.href);
    // Cartão grande (summary_large_image) mostra a imagem embaixo; o resto, miniatura ao lado.
    if (image) embed[meta['twitter:card'] === 'summary_large_image' || embed.type === 'video' ? 'image' : 'thumbnail'] = image;
  }
  return embed;
}

async function fetchEmbed(link) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const { res, url } = await open(link, { accept: 'text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5', signal, compressed: true });
  if (res.statusCode !== 200) {
    res.destroy();
    return null;
  }
  const type = contentType(res);
  if (IMAGE_TYPES.test(type)) {
    const size = imageSize(await readBody(res, MAX_PROBE));
    return { type: 'image', url: link, thumbnail: { url: url.href, proxy_url: proxyUrl(url.href), ...(size && size.width && size.height && size) } };
  }
  if (type === 'text/html' || type === 'application/xhtml+xml') return pageEmbed(link, res, url);
  res.destroy();
  return null;
}

const cache = new Map(); // link -> { at, promise }

// Prévia de um link (ou null). Resultados ficam 30 min em memória.
export function unfurl(link) {
  const hit = cache.get(link);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  const promise = limited(() => fetchEmbed(link)).catch(() => null);
  cache.delete(link);
  cache.set(link, { at: Date.now(), promise });
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return promise;
}

// Links de uma mensagem que ganham prévia. Como no Discord, <link> não tem prévia; aqui também
// ficam de fora links em código e em spoiler.
export function linkTargets(content) {
  const text = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\|\|[\s\S]*?\|\|/g, ' ')
    .replace(/\[[^[\]]+\]\(<[^)]*>\)/g, ' ')
    .replace(/<https?:\/\/[^\s>]+>/g, ' ');
  const links = [];
  for (const m of text.matchAll(/\[[^[\]]+\]\((https?:\/\/[^\s)>]+)\)|(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g)) {
    const link = m[1] ?? m[2];
    if (!links.includes(link) && parsePublicUrl(link)) links.push(link);
    if (links.length === MAX_LINKS) break;
  }
  return links;
}

// GET /embed-media?url=…&s=… : repassa a imagem de uma prévia.
export async function mediaProxy(req, res) {
  const url = String(req.query.url ?? '');
  if (!previewsEnabled || !validSignature(url, req.query.s)) return res.status(403).end();
  try {
    const { res: upstream } = await limited(() => open(url, { accept: 'image/*', signal: AbortSignal.timeout(TIMEOUT_MS * 2) }));
    const type = contentType(upstream);
    const length = Number(upstream.headers['content-length'] ?? 0);
    if (upstream.statusCode !== 200 || !IMAGE_TYPES.test(type) || length > MAX_MEDIA) {
      upstream.destroy();
      return res.status(upstream.statusCode === 200 ? 415 : 502).end();
    }
    res.set({
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'public, max-age=86400',
    });
    if (upstream.headers['content-encoding']) res.set('Content-Encoding', upstream.headers['content-encoding']);
    let sent = 0;
    upstream.on('data', (chunk) => {
      sent += chunk.length;
      if (sent > MAX_MEDIA) {
        upstream.destroy();
        res.destroy();
      }
    });
    upstream.on('error', () => res.destroy());
    upstream.pipe(res);
  } catch {
    if (!res.headersSent) res.status(502).end();
  }
}
