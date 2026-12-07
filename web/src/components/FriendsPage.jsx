import { Check, EllipsisVertical, MessageCircle, Search, UserX, Users, Volume2, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { askText, confirmDialog, openMenu, openPopout, showError } from '../lib/dialogs.js';
import { REL, useStore } from '../lib/store.js';
import { STATUS_LABELS, displayName } from '../lib/util.js';
import Avatar from './Avatar.jsx';
import { CustomStatus } from './CustomStatus.jsx';
import { openDm } from './UserPopout.jsx';
import { AddDiscordContact, DiscordLogo } from './Discord.jsx';
import {
  contactAsUser, contactName, discordKey, openDiscordContact, refreshDiscordContact, removeDiscordContact, renameDiscordContact,
} from '../lib/discord.js';
import { openProfile } from './UserProfile.jsx';

const TABS = [
  ['online', 'Online'],
  ['all', 'Todos'],
  ['pending', 'Pendente'],
  ['blocked', 'Bloqueado'],
];

const call = (promise) => promise.catch((e) => showError(e.message));

export default function FriendsPage() {
  const [tab, setTab] = useState('online');
  const relationships = useStore((s) => s.relationships);
  const pendingCount = Object.values(relationships).filter((r) => r.type === REL.INCOMING).length;

  return (
    <div className="friends">
      <header className="chat-header friends-header">
        <Users size={22} className="header-icon" />
        <h1>Amigos</h1>
        <span className="header-divider" />
        <nav className="friend-tabs">
          {TABS.map(([key, label]) => (
            <button key={key} className={`tab${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
              {label}
              {key === 'pending' && pendingCount > 0 && <span className="badge inline">{pendingCount}</span>}
            </button>
          ))}
          <button className={`tab add-friend${tab === 'add' ? ' active' : ''}`} onClick={() => setTab('add')}>Adicionar amigo</button>
        </nav>
      </header>
      <div className="friends-body">
        <section className="friends-main">{tab === 'add' ? <><AddFriend /><AddDiscordContact /></> : <FriendList tab={tab} />}</section>
        <ActiveNow />
      </div>
    </div>
  );
}

function AddFriend() {
  const [username, setUsername] = useState('');
  const [result, setResult] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/users/@me/relationships', { method: 'POST', body: { username: username.trim() } });
      setResult({ ok: true, text: `Sucesso! Seu pedido de amizade para ${username.trim()} foi enviado.` });
      setUsername('');
    } catch (err) {
      setResult({ ok: false, text: err.message });
    }
  };

  return (
    <div className="add-friend-panel">
      <h2>Adicionar amigo</h2>
      <p className="muted">Você pode adicionar amigos com o nome de usuário deles.</p>
      <form className={`add-friend-form${result ? (result.ok ? ' ok' : ' bad') : ''}`} onSubmit={submit}>
        <input
          value={username}
          autoFocus
          placeholder="Você pode adicionar amigos com o nome de usuário deles."
          onChange={(e) => {
            setUsername(e.target.value);
            setResult(null);
          }}
        />
        <button className="button brand small" disabled={!username.trim()}>Enviar pedido de amizade</button>
      </form>
      {result && <p className={result.ok ? 'success-text' : 'error'}>{result.text}</p>}
    </div>
  );
}

function FriendList({ tab }) {
  const relationships = useStore((s) => s.relationships);
  const users = useStore((s) => s.users);
  const presences = useStore((s) => s.presences);
  const activities = useStore((s) => s.activities);
  const [query, setQuery] = useState('');

  const wanted = {
    online: (r, id) => r.type === REL.FRIEND && (presences[id] ?? 'offline') !== 'offline',
    all: (r) => r.type === REL.FRIEND,
    pending: (r) => r.type === REL.INCOMING || r.type === REL.OUTGOING,
    blocked: (r) => r.type === REL.BLOCKED,
  }[tab];

  const rows = Object.entries(relationships)
    .filter(([id, r]) => wanted(r, id))
    .map(([id, r]) => ({ id, type: r.type, user: users[id] }))
    .filter(({ user }) => `${user.username} ${user.global_name ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => displayName(a.user).localeCompare(displayName(b.user)));
  const contacts = useStore((s) => s.discordContacts);
  const discordRows = tab === 'all'
    ? Object.values(contacts)
      .filter((c) => `${c.name ?? ''} ${c.global_name ?? ''} ${c.username ?? ''}`.toLowerCase().includes(query.toLowerCase()))
      .map((c) => ({ id: discordKey(c.id), discord: c, user: contactAsUser(c) }))
    : [];
  const shown = [...rows, ...discordRows].sort((a, b) => displayName(a.user).localeCompare(displayName(b.user)));

  const title = { online: 'Online', all: 'Todos os amigos', pending: 'Pendente', blocked: 'Bloqueado' }[tab];
  const empty = {
    online: 'Ninguém está online no momento. Que tal adicionar alguns amigos?',
    all: 'Você ainda não tem amigos. Use “Adicionar amigo” para enviar um pedido pelo nome de usuário.',
    pending: 'Não há pedidos de amizade pendentes. Que tal adicionar alguém?',
    blocked: 'Você não bloqueou ninguém.',
  }[tab];

  const removeFriend = async (user) => {
    const ok = await confirmDialog({
      title: `Remover '${displayName(user)}'`,
      body: `Tem certeza de que deseja remover ${displayName(user)} da sua lista de amigos?`,
      confirmLabel: 'Remover amizade',
      danger: true,
    });
    if (ok) call(api(`/users/@me/relationships/${user.id}`, { method: 'DELETE' }));
  };

  const block = async (user) => {
    const ok = await confirmDialog({
      title: `Bloquear ${displayName(user)}?`,
      body: 'As mensagens dessa pessoa ficarão ocultas para você, ela não poderá te mandar mensagens diretas e a amizade será desfeita.',
      confirmLabel: 'Bloquear',
      danger: true,
    });
    if (ok) call(api(`/users/@me/relationships/${user.id}`, { method: 'PUT', body: { type: REL.BLOCKED } }));
  };

  const subtitle = (row) => {
    if (row.type === REL.INCOMING) return 'Pedido de amizade recebido';
    if (row.type === REL.OUTGOING) return 'Pedido de amizade enviado';
    if (row.type === REL.BLOCKED) return 'Bloqueado';
    const status = presences[row.id] ?? 'offline';
    return status !== 'offline' && activities[row.id] ? <CustomStatus status={activities[row.id]} /> : STATUS_LABELS[status];
  };

  return (
    <>
      <div className="friend-search">
        <input placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Search size={18} />
      </div>
      <h3 className="friends-count">{title} — {shown.length}</h3>
      {shown.length === 0 && <div className="friends-empty">{empty}</div>}
      <div className="friend-rows">
        {shown.map((row) => (row.discord ? <DiscordFriendRow key={row.id} contact={row.discord} /> : (
          <div
            key={row.id}
            className="friend-row"
            onClick={() => row.type === REL.FRIEND && openDm(row.id)}
          >
            <button
              className="friend-identity"
              onClick={(e) => {
                e.stopPropagation();
                openPopout({ userId: row.id, rect: e.currentTarget.getBoundingClientRect() });
              }}
            >
              <Avatar user={row.user} size={32} status={row.type === REL.FRIEND ? (presences[row.id] ?? 'offline') : undefined} />
              <span className="friend-text">
                <span className="friend-name">{displayName(row.user)} <span className="friend-username">{row.user.username}</span></span>
                <span className="friend-sub">{subtitle(row)}</span>
              </span>
            </button>
            <div className="friend-actions" onClick={(e) => e.stopPropagation()}>
              {row.type === REL.FRIEND && (
                <>
                  <button className="round-button" aria-label="Enviar mensagem" title="Enviar mensagem" onClick={() => openDm(row.id)}>
                    <MessageCircle size={20} />
                  </button>
                  <button
                    className="round-button"
                    aria-label="Mais"
                    title="Mais"
                    onClick={(e) =>
                      openMenu({
                        rect: e.currentTarget.getBoundingClientRect(),
                        side: 'below',
                        items: [
                          { label: 'Ver perfil', onClick: () => openProfile(row.id) },
                          { separator: true },
                          { label: 'Remover amizade', danger: true, onClick: () => removeFriend(row.user) },
                          { label: 'Bloquear', danger: true, onClick: () => block(row.user) },
                        ],
                      })
                    }
                  >
                    <EllipsisVertical size={20} />
                  </button>
                </>
              )}
              {row.type === REL.INCOMING && (
                <button className="round-button accept" aria-label="Aceitar" title="Aceitar"
                  onClick={() => call(api(`/users/@me/relationships/${row.id}`, { method: 'PUT', body: {} }))}>
                  <Check size={20} />
                </button>
              )}
              {(row.type === REL.INCOMING || row.type === REL.OUTGOING) && (
                <button className="round-button deny" aria-label={row.type === REL.INCOMING ? 'Ignorar' : 'Cancelar'} title={row.type === REL.INCOMING ? 'Ignorar' : 'Cancelar'}
                  onClick={() => call(api(`/users/@me/relationships/${row.id}`, { method: 'DELETE' }))}>
                  <X size={20} />
                </button>
              )}
              {row.type === REL.BLOCKED && (
                <button className="round-button deny" aria-label="Desbloquear" title="Desbloquear"
                  onClick={() => call(api(`/users/@me/relationships/${row.id}`, { method: 'DELETE' }))}>
                  <UserX size={20} />
                </button>
              )}
            </div>
          </div>
        )))}
      </div>
    </>
  );
}

// Contato do Discord na lista de amigos: só as informações, com a logo do Discord ao lado do nome.
function DiscordFriendRow({ contact }) {
  const user = contactAsUser(contact);
  const name = contactName(contact);
  const rename = async () => {
    const value = await askText({ title: 'Editar nome do contato', label: 'Nome', initial: contact.name ?? '', confirmLabel: 'Salvar', maxLength: 32 });
    if (value !== null && value !== undefined) renameDiscordContact(contact.id, value.trim() || null);
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: `Remover '${name}'`,
      body: `Remover ${name} dos seus contatos do Discord? A conversa no Discord continua lá.`,
      confirmLabel: 'Remover contato',
      danger: true,
    });
    if (ok) removeDiscordContact(contact.id);
  };
  return (
    <div className="friend-row" onClick={() => openDiscordContact(contact.id)}>
      <span className="friend-identity">
        <Avatar user={user} size={32} />
        <span className="friend-text">
          <span className="friend-name">{name} <DiscordLogo size={14} />{contact.username && <span className="friend-username">{contact.username}</span>}</span>
        </span>
      </span>
      <div className="friend-actions" onClick={(e) => e.stopPropagation()}>
        <button className="round-button" aria-label="Enviar mensagem" title="Enviar mensagem" onClick={() => openDiscordContact(contact.id)}>
          <MessageCircle size={20} />
        </button>
        <button
          className="round-button"
          aria-label="Mais"
          title="Mais"
          onClick={(e) => openMenu({
            rect: e.currentTarget.getBoundingClientRect(),
            side: 'below',
            items: [
              { label: 'Editar nome', onClick: rename },
              { label: 'Atualizar nome e avatar', onClick: () => refreshDiscordContact(contact.id) },
              { label: 'Copiar ID do Discord', onClick: () => navigator.clipboard.writeText(contact.id) },
              { separator: true },
              { label: 'Remover contato', danger: true, onClick: remove },
            ],
          })}
        >
          <EllipsisVertical size={20} />
        </button>
      </div>
    </div>
  );
}

// Coluna "Ativo agora": amigos em canais de voz (as únicas atividades que o clone conhece).
function ActiveNow() {
  const relationships = useStore((s) => s.relationships);
  const voiceStates = useStore((s) => s.voiceStates);
  const users = useStore((s) => s.users);
  const channels = useStore((s) => s.channels);
  const guilds = useStore((s) => s.guilds);

  const active = Object.values(voiceStates).filter((v) => relationships[v.user_id]?.type === REL.FRIEND);
  return (
    <aside className="active-now">
      <h2>Ativo agora</h2>
      {active.length === 0 ? (
        <div className="active-empty">
          <h3>Por enquanto está tudo quieto…</h3>
          <p>Quando um amigo entrar em um canal de voz, a atividade dele vai aparecer aqui!</p>
        </div>
      ) : (
        active.map((v) => (
          <div key={v.user_id} className="active-card">
            <div className="active-user">
              <Avatar user={users[v.user_id]} size={32} status="online" />
              <span>
                <b>{displayName(users[v.user_id])}</b>
                <small>Em um canal de voz</small>
              </span>
            </div>
            <div className="active-where"><Volume2 size={14} /> {v.guild_id ? `${channels[v.channel_id]?.name} · ${guilds[v.guild_id]?.name}` : 'Chamada privada'}</div>
          </div>
        ))
      )}
    </aside>
  );
}
