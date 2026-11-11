import { Search } from 'lucide-react';
import { useState } from 'react';
import { EMOJI_CATEGORIES, availableEmojis, emojiKey, searchEmoji, usableRecent } from '../lib/emoji.js';
import { useStore } from '../lib/store.js';
import { CustomEmoji, EmojiGlyph, emojiLabel } from './Emoji.jsx';

// Seletor de emoji: busca, usados recentemente, os emojis personalizados de cada servidor do
// usuário (os do servidor atual primeiro) e as categorias padrão. onPick recebe o caractere ou,
// para um personalizado, "nome:id". Com custom={false} (status personalizado) só os padrão.
export default function EmojiPicker({ onPick, close, guildId = null, custom = true }) {
  const [query, setQuery] = useState('');
  const guilds = useStore((s) => s.guilds);
  const guildPositions = useStore((s) => s.guildPositions);
  const emojis = custom ? availableEmojis({ guilds, guildPositions }, guildId) : [];
  const pick = (value) => {
    onPick(value);
    close();
  };

  const standard = (list) => list.map(([emoji, keywords]) => ({ value: emoji, title: keywords.split(' ')[0] || emoji }));
  const customItems = (list) => list.map((e) => ({ value: emojiKey(e), title: `:${e.name}:`, emoji: e }));
  const q = query.trim().toLowerCase();

  let sections;
  if (q) {
    const matches = emojis
      .filter((e) => e.name.toLowerCase().includes(q))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)));
    sections = [{ name: 'Resultados', items: [...customItems(matches), ...standard(searchEmoji(query))] }];
  } else {
    const recent = usableRecent(emojis).map((value) => ({ value, title: emojiLabel(value) }));
    const byGuild = [...new Set(emojis.map((e) => e.guild_id))].map((id) => ({
      name: guilds[id].name,
      guild: guilds[id],
      items: customItems(emojis.filter((e) => e.guild_id === id)),
    }));
    sections = [
      { name: 'Usados recentemente', items: recent },
      ...byGuild,
      ...EMOJI_CATEGORIES.map((c) => ({ name: c.name, items: standard(c.emojis) })),
    ];
  }

  return (
    <div className="emoji-picker">
      <div className="emoji-search">
        <input placeholder="Encontre o emoji perfeito" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
        <Search size={16} />
      </div>
      <div className="emoji-sections">
        {sections.map((section) => (
          <section key={section.guild?.id ?? section.name}>
            <h3>
              {section.guild && (section.guild.icon
                ? <img className="emoji-section-icon" src={section.guild.icon} alt="" />
                : <span className="emoji-section-icon">{section.guild.name.slice(0, 1)}</span>)}
              {section.name}
            </h3>
            <div className="emoji-grid">
              {section.items.map((item) => (
                <button key={item.value} className="emoji-button" title={item.title} aria-label={item.title} onClick={() => pick(item.value)}>
                  {item.emoji ? <CustomEmoji id={item.emoji.id} name={item.emoji.name} /> : <EmojiGlyph value={item.value} />}
                </button>
              ))}
            </div>
          </section>
        ))}
        {q && !sections[0].items.length && <p className="muted center">Nenhum emoji encontrado.</p>}
      </div>
    </div>
  );
}
