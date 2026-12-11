import { ExternalLink, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDialogs } from '../lib/dialogs.js';
import {
  addDiscordContact, contactAsUser, contactName, contactUrl, discordAvatarUrl, discordNative, linkDiscord, markSent, rememberDm, unlinkDiscord,
} from '../lib/discord.js';
import { useStore } from '../lib/store.js';
import Avatar from './Avatar.jsx';

// A logo do Discord ao lado do nome: a única marca de que o contato é do Discord.
export function DiscordLogo({ size = 14, className = '' }) {
  return (
    <svg className={`discord-logo ${className}`} width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Discord">
      <title>Discord</title>
      <path
        fill="currentColor"
        d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"
      />
    </svg>
  );
}

// Conversa com um contato do Discord: no desktop, o site do Discord ocupa esta área (WebContentsView
// posicionada pelo processo principal); no navegador, um aviso com o link.
export function DiscordConversation({ contactId }) {
  const contact = useStore((s) => s.discordContacts[contactId]);
  const layer = useStore((s) => s.layer);
  const ringing = useStore((s) => Object.values(s.calls ?? {}).some((c) => c.ringing?.includes?.(s.user.id)));
  const dialogs = useDialogs();
  const covered = !!layer || dialogs.modals.length > 0 || !!dialogs.popout || !!dialogs.menu || ringing;
  const area = useRef(null);
  const url = contact ? contactUrl(contact) : null;

  // A view nativa fica por cima de tudo: some enquanto há menu, modal ou configurações abertos.
  useEffect(() => {
    if (!discordNative || !url || covered) {
      discordNative?.hide();
      return undefined;
    }
    const rect = () => {
      const r = area.current.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    };
    discordNative.show(contactId, url, rect());
    const update = () => discordNative.setBounds(rect());
    const observer = new ResizeObserver(update);
    observer.observe(area.current);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      discordNative.hide();
    };
  }, [contactId, url, covered]);

  useEffect(() => discordNative?.onNavigate((navigated) => rememberDm(contactId, navigated)), [contactId]);
  useEffect(() => discordNative?.onMessageSent?.((channelId) => markSent(channelId, contactId)), [contactId]);

  if (!contact) return <div className="chat discord-chat"><div className="discord-placeholder">Contato do Discord não encontrado.</div></div>;
  const user = contactAsUser(contact);
  return (
    <div className="chat discord-chat">
      <header className="chat-header">
        <Avatar user={user} size={24} />
        <h1 className="discord-chat-name">{contactName(contact)}</h1>
        <DiscordLogo size={16} className="discord-chat-logo" />
        {contact.username && contact.username !== contactName(contact) && <span className="muted small">{contact.username}</span>}
        <span className="header-spacer" />
        {discordNative && (
          <button className="icon-button" aria-label="Recarregar" title="Recarregar" onClick={() => discordNative.reload()}>
            <RotateCw size={18} />
          </button>
        )}
        <a className="icon-button" href={url} target="_blank" rel="noreferrer" aria-label="Abrir no navegador" title="Abrir no navegador">
          <ExternalLink size={18} />
        </a>
      </header>
      <div className="discord-view-area" ref={area}>
        {!discordNative ? (
          <div className="discord-placeholder">
            <DiscordLogo size={48} />
            <p>As conversas do Discord abrem dentro do app desktop.</p>
            <a className="button brand" href={url} target="_blank" rel="noreferrer">Abrir no Discord</a>
          </div>
        ) : covered ? (
          <div className="discord-placeholder"><DiscordLogo size={48} /></div>
        ) : null}
      </div>
    </div>
  );
}

// Adicionar contato do Discord (aba "Adicionar amigo").
export function AddDiscordContact() {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [result, setResult] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try {
      const c = await addDiscordContact(id, name);
      setResult({ ok: true, text: `${contactName(c)} foi adicionado(a) aos seus contatos.` });
      setId('');
      setName('');
    } catch (err) {
      setResult({ ok: false, text: err.message });
    }
  };
  return (
    <div className="add-friend-panel discord-add">
      <h2><DiscordLogo size={18} /> Adicionar contato do Discord</h2>
      <p className="muted">
        Cole o ID do usuário no Discord (no Discord: Configurações &gt; Avançado &gt; Modo de desenvolvedor; depois clique
        com o botão direito na pessoa &gt; Copiar ID do usuário). O nome é opcional quando o servidor consegue buscá-lo.
      </p>
      <form className={`add-friend-form discord-add-form${result ? (result.ok ? ' ok' : ' bad') : ''}`} onSubmit={submit}>
        <input value={id} placeholder="ID do usuário (ex.: 80351110224678912)" inputMode="numeric"
          onChange={(e) => { setId(e.target.value.replace(/\D/g, '')); setResult(null); }} />
        <input value={name} placeholder="Nome (opcional)" maxLength={32} onChange={(e) => { setName(e.target.value); setResult(null); }} />
        <button className="button brand small" disabled={id.length < 17}>Adicionar contato</button>
      </form>
      {result && <p className={result.ok ? 'success-text' : 'error'}>{result.text}</p>}
    </div>
  );
}

// Configurações de usuário > Conexões.
export function Connections() {
  const account = useStore((s) => s.user.discord);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [loggedOut, setLoggedOut] = useState(false);

  const link = async () => {
    setBusy(true);
    setError(null);
    try {
      await linkDiscord();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="page-title">Conexões</h2>
      <p className="muted">Vincule sua conta do Discord. Seus contatos do Discord aparecem junto dos amigos e das mensagens diretas.</p>
      <div className="connection-card">
        <DiscordLogo size={28} className="connection-logo" />
        {account ? (
          <>
            <Avatar user={{ username: account.username, avatar: discordAvatarUrl(account.id, account.avatar), color: '#5865f2' }} size={40} />
            <span className="connection-text">
              <b>{account.global_name ?? account.username}</b>
              <small className="muted">@{account.username} · Discord</small>
            </span>
            <button className="button danger outline small" onClick={unlinkDiscord}>Desvincular</button>
          </>
        ) : (
          <>
            <span className="connection-text">
              <b>Discord</b>
              <small className="muted">Entre com a sua conta do Discord para vincular.</small>
            </span>
            <button className="button brand small" disabled={busy} onClick={link}>{busy ? 'Aguardando…' : 'Vincular'}</button>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {discordNative && (
        <>
          <div className="divider" />
          <h3 className="section-heading">Sessão do Discord neste app</h3>
          <p className="muted small">
            O login do Discord fica salvo neste computador para abrir as conversas. O app não lê nem guarda o seu token do Discord.
          </p>
          <button className="button danger outline small" disabled={loggedOut}
            onClick={async () => { await discordNative.logout(); setLoggedOut(true); }}>
            {loggedOut ? 'Você saiu do Discord' : 'Sair do Discord'}
          </button>
        </>
      )}
    </>
  );
}
