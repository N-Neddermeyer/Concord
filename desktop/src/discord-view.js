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
      webPreferences: { session: discordSession(), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    view.setBackgroundColor('#313338');
    win.contentView.addChildView(view);
    const contents = view.webContents;
    lockToDiscord(contents);
    contents.on('dom-ready', () => contents.insertCSS(THEME).catch(() => {}));
    const report = (_event, url) => win.webContents.send('CLONE_DISCORD_NAVIGATED', url);
    contents.on('did-navigate', report);
    contents.on('did-navigate-in-page', report);
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
        contents.toggleDevTools();
        event.preventDefault();
      }
    });
    return view;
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
      view.webContents.loadURL(url);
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
