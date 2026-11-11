import { useState } from 'react';
import { emojiUrl, parseCustom } from '../lib/emoji.js';

// Imagem de um emoji personalizado. Se o emoji foi excluído, aparece como :nome:.
export function CustomEmoji({ id, name, className = '' }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="emoji-missing">:{name}:</span>;
  return (
    <img
      className={`emoji-custom ${className}`}
      src={emojiUrl(id)}
      alt={`:${name}:`}
      title={`:${name}:`}
      draggable={false}
      loading="lazy"
      onError={() => setBroken(true)}
    />
  );
}

// Um emoji guardado como texto: o próprio caractere ou "nome:id" (personalizado).
export function EmojiGlyph({ value, className }) {
  const custom = parseCustom(value);
  return custom ? <CustomEmoji id={custom.id} name={custom.name} className={className} /> : <span className={className}>{value}</span>;
}

// Nome para títulos e dicas: :nome: para os personalizados.
export const emojiLabel = (value) => {
  const custom = parseCustom(value);
  return custom ? `:${custom.name}:` : value;
};
