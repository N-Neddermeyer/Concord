import { X } from 'lucide-react';
import { openModal } from '../lib/dialogs.js';
import { suppressEmbeds } from '../lib/messages.js';
import { MediaViewer } from './Attachments.jsx';

// Prévias de links (embeds) de uma mensagem, no visual do Discord: cartão com barra colorida,
// site, título, descrição e imagem (miniatura ao lado ou grande embaixo); um link direto para
// uma imagem vira só a imagem. As imagens vêm pelo servidor (proxy_url).

const fit = (media, maxW, maxH) => {
  if (!media.width || !media.height) return { maxWidth: maxW, maxHeight: maxH };
  const scale = Math.min(1, maxW / media.width, maxH / media.height);
  return { width: Math.round(media.width * scale), height: Math.round(media.height * scale) };
};

const filenameOf = (url) => {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop()) || url;
  } catch {
    return url;
  }
};

function openImage(media, link) {
  openModal(MediaViewer, {
    items: [{ url: media.proxy_url, href: link, filename: filenameOf(media.url), width: media.width, height: media.height }],
    index: 0,
  });
}

function EmbedImage({ media, link, maxW, maxH, className }) {
  return (
    <button className={`embed-media ${className}`} style={fit(media, maxW, maxH)} onClick={() => openImage(media, link)} aria-label="Abrir imagem">
      <img src={media.proxy_url} alt="" loading="lazy" draggable={false} />
    </button>
  );
}

function LinkEmbed({ embed }) {
  const color = embed.color !== undefined ? `#${embed.color.toString(16).padStart(6, '0')}` : undefined;
  return (
    <article className="embed" style={color ? { borderLeftColor: color } : undefined}>
      <div className="embed-grid">
        <div className="embed-text">
          {embed.provider?.name && <div className="embed-provider">{embed.provider.name}</div>}
          {embed.title && <a className="embed-title" href={embed.url} target="_blank" rel="noreferrer">{embed.title}</a>}
          {embed.description && <div className="embed-description">{embed.description}</div>}
        </div>
        {embed.thumbnail && <EmbedImage media={embed.thumbnail} link={embed.url} maxW={80} maxH={80} className="thumbnail" />}
      </div>
      {embed.image && <EmbedImage media={embed.image} link={embed.url} maxW={400} maxH={300} className="large" />}
    </article>
  );
}

export default function MessageEmbeds({ message, canSuppress }) {
  const embeds = message.embeds ?? [];
  if (!embeds.length) return null;
  return (
    <div className="embeds">
      {embeds.map((embed, i) => (
        <div key={`${embed.url}-${i}`} className="embed-wrapper">
          {embed.type === 'image' && embed.thumbnail
            ? <EmbedImage media={embed.thumbnail} link={embed.url} maxW={400} maxH={300} className="standalone" />
            : <LinkEmbed embed={embed} />}
          {canSuppress && i === 0 && (
            <button className="embed-remove" aria-label="Remover prévias" title="Remover prévias" onClick={() => suppressEmbeds(message)}>
              <X size={16} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// Link direto para uma imagem, sozinho na mensagem: o Discord esconde o texto e mostra só a imagem.
export const isOnlyImageLink = (message) =>
  message.embeds?.length === 1 && message.embeds[0].type === 'image' && message.embeds[0].url === message.content.trim();
