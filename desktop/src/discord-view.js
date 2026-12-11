// Conversas do Discord de verdade dentro do app: o site do Discord numa WebContentsView sobre a
// área do chat, numa sessão própria e persistente (o login fica salvo). O app nunca lê o token:
// só posiciona a view, injeta o tema (discord-theme.css) e avisa a página da URL atual.
const { BrowserWindow, WebContentsView, app, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const PARTITION = 'persist:discord';
const THEME = fs.readFileSync(path.join(__dirname, 'discord-theme.css'), 'utf8');
const DISCORD_HOSTS = /(^|\.)(discord\.com|discordapp\.com|discord\.gg|discord\.media)$/i;

const isDiscord = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && DISCORD_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
};
const openExternal = (url) => {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
};

// O site do Discord procura o aplicativo instalado no PC pelo servidor RPC local (portas 6463 a
// 6472) e, quando acha, oferece "abrir no aplicativo". Bloqueadas, a página segue no navegador.
const LOCAL_DISCORD_RPC = /^(?:https?|wss?):\/\/(?:127\.0\.0\.1|localhost|\[::1\]):64(?:6[3-9]|7[0-2])(?:[/?#]|$)/i;

// Envio de mensagem pelo Discord (POST /api/vN/channels/:id/messages): só o endereço é lido, para
// subir o contato na lista de DMs do app, como as outras DMs. Conteúdo e token não passam por aqui.
const SEND_MESSAGE = /^https:\/\/(?:[\w-]+\.)?discord\.com\/api\/(?:v\d+\/)?channels\/(\d{17,20})\/messages(?:[?#]|$)/i;
let onMessageSent = () => {};

// Caminho de uma URL do Discord que a própria página pode abrir sem recarregar.
const inPagePath = (url) => {
  try {
    const u = new URL(url);
    return isDiscord(url) && /^\/(channels|users)\//.test(u.pathname) ? u.pathname + u.search + u.hash : null;
  } catch {
    return null;
  }
};

let configured = false;
function discordSession() {
  const ses = session.fromPartition(PARTITION);
  if (configured) return ses;
  configured = true;
  // Sem "Electron/…" no user agent: para o Discord é um Chrome comum.
  ses.setUserAgent(app.userAgentFallback.replace(/\s(Electron|clone[\w.-]*|desktop)\/\S+/gi, ''));
  // Microfone/câmera (chamadas), notificações e área de transferência só para o próprio Discord.
  const allowed = new Set(['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen']);
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(isDiscord(details.requestingUrl ?? contents.getURL()) && allowed.has(permission));
  });
  ses.setPermissionCheckHandler((_contents, permission, origin) => isDiscord(origin) && allowed.has(permission));
  // A sessão só aceita um observador de requisições: o bloqueio do RPC e o aviso de envio ficam juntos.
  ses.webRequest.onBeforeRequest((details, callback) => {
    if (LOCAL_DISCORD_RPC.test(details.url)) return callback({ cancel: true });
    const sent = details.method === 'POST' && SEND_MESSAGE.exec(details.url);
    if (sent) onMessageSent(sent[1]);
    callback({});
  });
  return ses;
}

// A view só navega dentro do Discord; links externos abrem no navegador padrão.
function lockToDiscord(contents, extraAllowed = () => false) {
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (isDiscord(url) || extraAllowed(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  contents.on('will-redirect', (event, url) => {
    if (isDiscord(url) || extraAllowed(url)) return;
    event.preventDefault();
  });
}

function registerDiscord({ getMainWindow, appOrigin, on, handle }) {
  let view = null;
  let visible = false;
  let currentKey = null; // contato aberto na view

  onMessageSent = (channelId) => getMainWindow()?.webContents.send('CLONE_DISCORD_SENT', channelId);

  const zoom = () => getMainWindow()?.webContents.getZoomFactor() ?? 1;
  // Retângulo em px CSS da página -> px da janela (DIP), considerando o zoom do app.
  const applyBounds = (rect) => {
    if (!view || !rect) return;
    const z = zoom();
    const n = (v) => Math.max(0, Math.round(Number(v) * z) || 0);
    view.setBounds({ x: n(rect.x), y: n(rect.y), width: n(rect.width), height: n(rect.height) });
  };

  const ensureView = () => {
    const win = getMainWindow();
    if (!win) return null;
    if (view) return view;
    view = new WebContentsView({
      webPreferences: {
        session: discordSession(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // Escondida, a view continua com os timers em dia: sem isso o Chromium os segura, o Discord
        // deixa de mandar os sinais de vida da conexão e cai ("Conectando…" ao voltar).
        backgroundThrottling: false,
      },
    });
    view.setBackgroundColor('#313338');
    win.contentView.addChildView(view);
    const contents = view.webContents;
    lockToDiscord(contents);
    contents.on('dom-ready', () => contents.insertCSS(THEME).catch(() => {}));
    const report = (_event, url) => win.webContents.send('CLONE_DISCORD_NAVIGATED', url);
    contents.on('did-navigate', report);
    contents.on('did-navigate-in-page', report);
    // A página do Discord travou ou foi encerrada: carrega de novo a conversa aberta.
    contents.on('render-process-gone', (_event, details) => {
      if (details.reason === 'clean-exit') return;
      setTimeout(() => view && !contents.isDestroyed() && contents.reload(), 1000);
    });
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
        contents.toggleDevTools();
        event.preventDefault();
      }
    });
    return view;
  };

  // Trocar de contato com o Discord já aberto (e logado): a própria página troca de conversa, como
  // ao clicar numa DM lá, sem recarregar nem reconectar. Fora disso (primeira vez, tela de login),
  // carrega a URL.
  const navigate = (url) => {
    const contents = view.webContents;
    const target = inPagePath(url);
    if (!target || contents.isLoading() || !inPagePath(contents.getURL())) return contents.loadURL(url);
    contents.executeJavaScript(
      `history.pushState(null, '', ${JSON.stringify(target)}); dispatchEvent(new PopStateEvent('popstate', { state: null })); true`,
    ).catch(() => contents.loadURL(url));
  };

  // Abre (ou troca) a conversa: só URLs do Discord.
  on('CLONE_DISCORD_SHOW', (payload) => {
    const url = String(payload?.url ?? '');
    if (!isDiscord(url) || !ensureView()) return;
    applyBounds(payload.rect);
    view.setVisible(true);
    visible = true;
    // Mesmo contato de antes (voltou à conversa): mantém a página como a pessoa deixou.
    const key = String(payload.key ?? url);
    if (key !== currentKey || !view.webContents.getURL()) {
      currentKey = key;
      navigate(url);
    }
  });
  on('CLONE_DISCORD_BOUNDS', (rect) => visible && applyBounds(rect));
  on('CLONE_DISCORD_HIDE', () => {
    visible = false;
    view?.setVisible(false);
  });
  on('CLONE_DISCORD_RELOAD', () => view?.webContents.reload());

  // Sair do Discord: apaga a sessão salva (cookies, armazenamento) e fecha a view.
  handle('CLONE_DISCORD_LOGOUT', async () => {
    if (view) {
      getMainWindow()?.contentView.removeChildView(view);
      view.webContents.close();
      view = null;
      currentKey = null;
      visible = false;
    }
    await discordSession().clearStorageData();
    return true;
  });

  // Vincular a conta: a autorização do OAuth2 numa janela do app, na mesma sessão da webview.
  // Assim, quem entra no Discord aqui já fica com o login salvo para as conversas.
  handle('CLONE_DISCORD_AUTHORIZE', (rawUrl) => new Promise((resolve) => {
    let url;
    try {
      url = new URL(String(rawUrl));
    } catch {
      return resolve(false);
    }
    if (!isDiscord(url.href) || !url.pathname.startsWith('/oauth2/authorize')) return resolve(false);
    const parent = getMainWindow();
    const win = new BrowserWindow({
      parent,
      modal: true,
      width: 520,
      height: 780,
      autoHideMenuBar: true,
      backgroundColor: '#313338',
      title: 'Vincular ao Discord',
      webPreferences: { session: discordSession(), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    const isCallback = (u) => {
      try {
        const parsed = new URL(u);
        return parsed.origin === appOrigin && parsed.pathname === '/discord/callback';
      } catch {
        return false;
      }
    };
    lockToDiscord(win.webContents, isCallback);
    let done = false;
    win.webContents.on('did-finish-load', () => {
      if (!isCallback(win.webContents.getURL())) return;
      done = true;
      setTimeout(() => !win.isDestroyed() && win.close(), 1500); // deixa ler a mensagem de sucesso
    });
    win.on('closed', () => resolve(done));
    win.loadURL(url.href);
  }));
}

module.exports = { registerDiscord };
