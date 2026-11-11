import { Folder, MessageCircle, Plus } from 'lucide-react';
import { useState } from 'react';
import { openMenu, openModal, pointRect } from '../lib/dialogs.js';
import { barEntries, folderColor, moveInBar, saveBar, ungroupFolder } from '../lib/folders.js';
import { HOME, dispatch, dmRecipient, isPrivate, isUnread, navigate, privateChannelName, useStore } from '../lib/store.js';
import Avatar, { GroupIcon, GuildIcon } from './Avatar.jsx';
import { AddGuildModal, FolderSettingsModal } from './modals.jsx';

function Badge({ count }) {
  if (!count) return null;
  return <span className="badge">{count > 99 ? '99+' : count}</span>;
}

function Item({ label, active, unread, mentions, onClick, onContextMenu, className = '', style, children, onHover, dragProps, dropClass = '' }) {
  return (
    <div className={`guild-item${dropClass}`} {...dragProps}>
      <span className={`pill${active ? ' active' : unread ? ' unread' : ''}`} />
      <button
        className={`guild-icon ${className}${active ? ' active' : ''}`}
        style={style}
        aria-label={label}
        onClick={onClick}
        onContextMenu={onContextMenu}
        onMouseEnter={(e) => onHover({ label, top: e.currentTarget.getBoundingClientRect() })}
        onMouseLeave={() => onHover(null)}
      >
        {children}
      </button>
      <Badge count={mentions} />
    </div>
  );
}

export default function GuildBar() {
  const guilds = useStore((s) => s.guilds);
  const guildOrder = useStore((s) => s.guildOrder);
  const guildFolders = useStore((s) => s.guildFolders);
  const openFolders = useStore((s) => s.openFolders);
  const current = useStore((s) => s.nav.guildId);
  const channels = useStore((s) => s.channels);
  const mentions = useStore((s) => s.mentions);
  const state = useStore((s) => s);
  const [tooltip, setTooltip] = useState(null);
  const [drag, setDrag] = useState(null); // { kind: 'guild' | 'folder', id }
  const [drop, setDrop] = useState(null); // { kind, id, where: 'before' | 'after' | 'into' }

  const entries = barEntries(guildOrder, guildFolders);

  // Arrastar muda a ordem na barra; soltar um servidor no meio de outro (ou de uma pasta) agrupa
  // os dois numa pasta. Ordem e pastas ficam salvas na conta, como no Discord.
  const dragProps = (target) => ({
    draggable: true,
    onDragStart: (e) => {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', target.id);
      setDrag(target);
      setTooltip(null);
    },
    onDragEnd: () => {
      setDrag(null);
      setDrop(null);
    },
    onDragOver: (e) => {
      if (!drag || (drag.kind === target.kind && drag.id === target.id)) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const y = (e.clientY - rect.top) / rect.height;
      const canNest = drag.kind === 'guild' && !target.open;
      const where = canNest ? (y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'into') : y < 0.5 ? 'before' : 'after';
      if (drop?.kind !== target.kind || drop.id !== target.id || drop.where !== where) setDrop({ ...target, where });
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = drag && drop && moveInBar(entries, drag, drop);
      if (next) saveBar(next);
      setDrag(null);
      setDrop(null);
    },
  });
  const dropClass = (kind, id) =>
    (drop?.kind === kind && drop.id === id ? ` drop-${drop.where}` : '') + (drag?.kind === kind && drag.id === id ? ' dragging' : '');

  const unreadDms = Object.values(channels).filter((c) => isPrivate(c) && mentions[c.id]);
  const guildStatus = (guildIds) => {
    let unread = false;
    let count = 0;
    for (const c of Object.values(channels)) {
      if (!guildIds.includes(c.guild_id) || c.type !== 0) continue;
      unread ||= isUnread(state, c);
      count += mentions[c.id] ?? 0;
    }
    return { unread, count };
  };

  const guildItem = (id) => {
    const { unread, count } = guildStatus([id]);
    return (
      <Item
        key={id}
        label={guilds[id].name}
        active={current === id}
        unread={unread}
        mentions={count}
        onClick={() => navigate(id)}
        onHover={setTooltip}
        dragProps={dragProps({ kind: 'guild', id })}
        dropClass={dropClass('guild', id)}
      >
        <GuildIcon guild={guilds[id]} />
      </Item>
    );
  };

  const folderMenu = (e, folder) => {
    e.preventDefault();
    openMenu({
      rect: pointRect(e),
      side: 'right',
      items: [
        { label: 'Configurações da pasta', onClick: () => openModal(FolderSettingsModal, { folder }) },
        { label: 'Desfazer pasta', danger: true, onClick: () => ungroupFolder(folder.id) },
      ],
    });
  };

  const folderItem = ({ folder, ids }) => {
    const open = !!openFolders[folder.id];
    const color = folderColor(folder);
    const { unread, count } = guildStatus(ids);
    const label = folder.name || ids.map((id) => guilds[id].name).join(', ');
    const toggle = () => dispatch({ type: 'TOGGLE_FOLDER', d: folder.id });
    const header = (
      <Item
        label={label}
        active={!open && ids.includes(current)}
        unread={!open && unread}
        mentions={open ? 0 : count}
        onClick={toggle}
        onContextMenu={(e) => folderMenu(e, folder)}
        onHover={setTooltip}
        className={`folder${open ? ' open' : ''}`}
        style={{ '--folder-color': color }}
        dragProps={dragProps({ kind: 'folder', id: folder.id, open })}
        dropClass={dropClass('folder', folder.id)}
      >
        {open ? (
          <Folder size={22} fill="currentColor" />
        ) : (
          <span className="folder-grid">
            {ids.slice(0, 4).map((id) => (
              <span key={id} className="folder-mini"><GuildIcon guild={guilds[id]} size={16} /></span>
            ))}
          </span>
        )}
      </Item>
    );
    if (!open) return <div key={folder.id} className="guild-folder">{header}</div>;
    return (
      <div key={folder.id} className="guild-folder open" style={{ '--folder-color': color }}>
        {header}
        {ids.map(guildItem)}
      </div>
    );
  };

  return (
    <nav className="guild-bar">
      <Item label="Mensagens diretas" active={current === HOME} onClick={() => navigate(HOME)} onHover={setTooltip} className="home">
        <MessageCircle size={26} />
      </Item>

      {unreadDms.map((c) => {
        return (
          <Item key={c.id} label={privateChannelName(state, c)} unread mentions={mentions[c.id]} onClick={() => navigate(HOME, c.id)} onHover={setTooltip} className="dm">
            {c.type === 1 ? <Avatar user={dmRecipient(state, c)} size={48} /> : <GroupIcon channel={c} size={48} />}
          </Item>
        );
      })}

      <div className="guild-separator" />

      {entries.map((entry) => (entry.folder ? folderItem(entry) : guildItem(entry.ids[0])))}

      <Item label="Adicionar um servidor" onClick={() => openModal(AddGuildModal)} onHover={setTooltip} className="action">
        <Plus size={24} />
      </Item>

      {tooltip && (
        <div className="tooltip right" style={{ top: tooltip.top.top + tooltip.top.height / 2, left: tooltip.top.right + 12 }}>
          {tooltip.label}
        </div>
      )}
    </nav>
  );
}
