// Ponte mínima entre a página e o processo principal (equivalente ao DiscordNative).
// A página não tem acesso ao Node; só a estas funções.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('CloneNative', {
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.send('CLONE_WINDOW_MINIMIZE'),
    maximize: () => ipcRenderer.send('CLONE_WINDOW_MAXIMIZE'),
    close: () => ipcRenderer.send('CLONE_WINDOW_CLOSE'),
    focus: () => ipcRenderer.send('CLONE_WINDOW_FOCUS'),
    flashFrame: (flag) => ipcRenderer.send('CLONE_WINDOW_FLASH', !!flag),
    isMaximized: () => ipcRenderer.invoke('CLONE_WINDOW_IS_MAXIMIZED'),
    getZoom: () => ipcRenderer.invoke('CLONE_WINDOW_GET_ZOOM'),
    setZoom: (factor) => ipcRenderer.send('CLONE_WINDOW_SET_ZOOM', Number(factor)),
    onMaximizeChange: (callback) => {
      const listener = (_event, maximized) => callback(!!maximized);
      ipcRenderer.on('CLONE_WINDOW_MAXIMIZED', listener);
      return () => ipcRenderer.removeListener('CLONE_WINDOW_MAXIMIZED', listener);
    },
  },
  app: {
    getInfo: () => ipcRenderer.invoke('CLONE_APP_GET_INFO'),
  },
  screen: {
    getSources: () => ipcRenderer.invoke('CLONE_SCREEN_GET_SOURCES'),
    select: (id) => ipcRenderer.send('CLONE_SCREEN_SELECT', String(id)),
  },
  // Discord de verdade: a conversa abre o site do Discord sobre a área do chat (rect em px CSS).
  discord: {
    authorize: (url) => ipcRenderer.invoke('CLONE_DISCORD_AUTHORIZE', String(url)),
    show: (key, url, rect) => ipcRenderer.send('CLONE_DISCORD_SHOW', { key: String(key), url: String(url), rect }),
    setBounds: (rect) => ipcRenderer.send('CLONE_DISCORD_BOUNDS', rect),
    hide: () => ipcRenderer.send('CLONE_DISCORD_HIDE'),
    reload: () => ipcRenderer.send('CLONE_DISCORD_RELOAD'),
    logout: () => ipcRenderer.invoke('CLONE_DISCORD_LOGOUT'),
    onNavigate: (callback) => {
      const listener = (_event, url) => callback(String(url));
      ipcRenderer.on('CLONE_DISCORD_NAVIGATED', listener);
      return () => ipcRenderer.removeListener('CLONE_DISCORD_NAVIGATED', listener);
    },
    // Uma mensagem foi enviada pelo Discord, no canal (DM) informado.
    onMessageSent: (callback) => {
      const listener = (_event, channelId) => callback(String(channelId));
      ipcRenderer.on('CLONE_DISCORD_SENT', listener);
      return () => ipcRenderer.removeListener('CLONE_DISCORD_SENT', listener);
    },
  },
  // Pressione para falar: a tecla (código virtual do Windows, ou null para parar) é lida fora de foco.
  ptt: {
    setKey: (vk) => ipcRenderer.send('CLONE_PTT_SET_KEY', vk === null ? null : Number(vk)),
    onChange: (callback) => {
      const listener = (_event, down) => callback(!!down);
      ipcRenderer.on('CLONE_PTT_STATE', listener);
      return () => ipcRenderer.removeListener('CLONE_PTT_STATE', listener);
    },
  },
});
