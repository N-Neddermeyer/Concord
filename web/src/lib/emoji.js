// Emojis do seletor de reações (subconjunto, com palavras-chave em português para a busca).
export const EMOJI_CATEGORIES = [
  {
    name: 'Pessoas',
    emojis: [
      ['😀', 'sorriso feliz'], ['😃', 'feliz alegre'], ['😄', 'rindo feliz'], ['😁', 'sorrisao'], ['😆', 'gargalhada'],
      ['😅', 'suor nervoso'], ['😂', 'chorando de rir risada'], ['🤣', 'rolando de rir'], ['🙂', 'sorriso leve'], ['😉', 'piscada'],
      ['😊', 'corado feliz'], ['😇', 'anjo'], ['🥰', 'apaixonado coracoes'], ['😍', 'olhos de coracao amor'], ['😘', 'beijo'],
      ['😋', 'delicia'], ['😛', 'lingua'], ['😜', 'brincadeira lingua'], ['🤪', 'maluco'], ['🤔', 'pensando hmm'],
      ['🤨', 'desconfiado'], ['😐', 'neutro'], ['😑', 'sem expressao'], ['😶', 'sem boca'], ['🙄', 'revirando olhos'],
      ['😏', 'sorriso de lado'], ['😬', 'careta'], ['😌', 'aliviado'], ['😴', 'dormindo sono'], ['😷', 'mascara doente'],
      ['🤒', 'febre'], ['🤯', 'mente explodindo'], ['🥳', 'festa'], ['😎', 'oculos legal'], ['🤓', 'nerd'],
      ['😕', 'confuso'], ['😟', 'preocupado'], ['😮', 'surpreso uau'], ['😲', 'chocado'], ['😳', 'envergonhado'],
      ['🥺', 'por favor'], ['😢', 'chorando triste'], ['😭', 'chorando muito'], ['😱', 'grito medo'], ['😤', 'bufando'],
      ['😡', 'bravo raiva'], ['🤬', 'xingando'], ['💀', 'caveira morri'], ['🤡', 'palhaco'], ['👻', 'fantasma'],
      ['👍', 'joinha positivo sim'], ['👎', 'negativo nao'], ['👌', 'ok'], ['✌️', 'paz'], ['🤞', 'dedos cruzados sorte'],
      ['👏', 'palmas aplausos'], ['🙌', 'celebrar maos'], ['🙏', 'por favor obrigado reza'], ['💪', 'forca braco'], ['👀', 'olhos olhando'],
      ['👋', 'tchau oi aceno'], ['🤝', 'aperto de mao acordo'],
    ],
  },
  {
    name: 'Natureza',
    emojis: [
      ['🐶', 'cachorro'], ['🐱', 'gato'], ['🐭', 'rato'], ['🦊', 'raposa'], ['🐻', 'urso'], ['🐼', 'panda'],
      ['🐸', 'sapo'], ['🐵', 'macaco'], ['🦄', 'unicornio'], ['🐝', 'abelha'], ['🦋', 'borboleta'], ['🌸', 'flor cerejeira'],
      ['🌹', 'rosa'], ['🌻', 'girassol'], ['🌲', 'arvore'], ['🔥', 'fogo'], ['🌈', 'arco iris'], ['☀️', 'sol'],
      ['🌙', 'lua'], ['⭐', 'estrela'], ['⚡', 'raio'], ['❄️', 'neve'],
    ],
  },
  {
    name: 'Comidas',
    emojis: [
      ['🍎', 'maca'], ['🍌', 'banana'], ['🍉', 'melancia'], ['🍓', 'morango'], ['🍕', 'pizza'], ['🍔', 'hamburguer'],
      ['🍟', 'batata frita'], ['🌭', 'cachorro quente'], ['🍿', 'pipoca'], ['🍩', 'rosquinha'], ['🍪', 'biscoito'], ['🎂', 'bolo aniversario'],
      ['☕', 'cafe'], ['🍺', 'cerveja'], ['🍷', 'vinho'], ['🥤', 'refrigerante'],
    ],
  },
  {
    name: 'Atividades',
    emojis: [
      ['⚽', 'futebol bola'], ['🏀', 'basquete'], ['🎮', 'videogame jogo'], ['🎲', 'dado'], ['🎯', 'alvo'], ['🎸', 'guitarra'],
      ['🎧', 'fone musica'], ['🎉', 'festa confete'], ['🎁', 'presente'], ['🏆', 'trofeu'], ['🥇', 'medalha ouro'], ['🚀', 'foguete'],
    ],
  },
  {
    name: 'Símbolos',
    emojis: [
      ['❤️', 'coracao amor'], ['🧡', 'coracao laranja'], ['💛', 'coracao amarelo'], ['💚', 'coracao verde'], ['💙', 'coracao azul'],
      ['💜', 'coracao roxo'], ['🖤', 'coracao preto'], ['💔', 'coracao partido'], ['💯', 'cem'], ['✅', 'certo feito'],
      ['❌', 'errado x'], ['❓', 'pergunta'], ['❗', 'exclamacao'], ['⚠️', 'aviso'], ['💤', 'sono'], ['💬', 'balao fala'],
      ['➕', 'mais'], ['🆗', 'ok'],
    ],
  },
];

const ALL = EMOJI_CATEGORIES.flatMap((c) => c.emojis);
const DEFAULT_RECENT = ['👍', '❤️', '😂', '😮'];

export function searchEmoji(query) {
  const q = query.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return ALL.filter(([, keywords]) => keywords.includes(q));
}

// Usados recentemente (mostrados no topo do seletor e no menu de 3 pontos).
export function recentEmoji() {
  try {
    const saved = JSON.parse(localStorage.getItem('recentEmoji') ?? '[]');
    return [...new Set([...saved, ...DEFAULT_RECENT])].slice(0, 8);
  } catch {
    return DEFAULT_RECENT;
  }
}

export function rememberEmoji(emoji) {
  try {
    const list = [emoji, ...recentEmoji().filter((e) => e !== emoji)].slice(0, 8);
    localStorage.setItem('recentEmoji', JSON.stringify(list));
  } catch {
    // sem armazenamento: só não lembra
  }
}

// --- emojis personalizados dos servidores ---
// Na mensagem: <:nome:id> (ou <a:nome:id>, animado). Nas reações e nos recentes: "nome:id".

export const CUSTOM_MARKUP = /<a?:(\w{2,32}):(\d{17,20})>/g;
const CUSTOM_KEY = /^(\w{2,32}):(\d{17,20})$/;

export const emojiUrl = (id) => `/emojis/${id}`;
export const emojiKey = (emoji) => `${emoji.name}:${emoji.id}`;

export function parseCustom(key) {
  const m = CUSTOM_KEY.exec(key ?? '');
  return m && { name: m[1], id: m[2] };
}

// Duas reações são a mesma se forem o mesmo emoji (os personalizados pelo id: o nome pode mudar).
export const sameEmoji = (a, b) => a === b || (!!parseCustom(a) && parseCustom(a)?.id === parseCustom(b)?.id);

// Emojis de todos os servidores do usuário, na ordem da barra, com os do servidor atual primeiro.
export function availableEmojis(state, guildId) {
  const ids = Object.keys(state.guilds).sort((a, b) => {
    const pa = state.guildPositions.indexOf(a);
    const pb = state.guildPositions.indexOf(b);
    return (a === guildId ? -1 : 0) - (b === guildId ? -1 : 0) || (pa === -1 ? Infinity : pa) - (pb === -1 ? Infinity : pb);
  });
  return ids.flatMap((id) => (state.guilds[id].emojis ?? []).map((e) => ({ ...e, guild_id: id })));
}

// Recentes que ainda dá para usar (um personalizado some se o emoji foi excluído ou se o usuário
// saiu do servidor).
export function usableRecent(emojis) {
  const ids = new Set(emojis.map((e) => e.id));
  return recentEmoji().filter((key) => !parseCustom(key) || ids.has(parseCustom(key).id));
}

const outsideCode = (text, fn) => text.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : fn(part))).join('');

// Compositor -> mensagem: :nome: vira <:nome:id> (fora de código), como faz o cliente do Discord.
export function encodeEmojis(text, emojis) {
  const byName = new Map();
  for (const e of emojis) if (!byName.has(e.name)) byName.set(e.name, e);
  return outsideCode(text, (part) => part.replace(/<a?:\w{2,32}:\d{17,20}>|:(\w{2,32}):/g, (all, name) => {
    const e = name && byName.get(name);
    return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : all;
  }));
}

// Mensagem -> editor: <:nome:id> volta a :nome: quando :nome: leva ao mesmo emoji.
export function decodeEmojis(text, emojis) {
  const byName = new Map();
  for (const e of emojis) if (!byName.has(e.name)) byName.set(e.name, e);
  return text.replace(CUSTOM_MARKUP, (all, name, id) => (byName.get(name)?.id === id ? `:${name}:` : all));
}

// Texto simples (notificações): <:nome:id> vira :nome:.
export const plainEmojis = (text) => text.replace(CUSTOM_MARKUP, ':$1:');
