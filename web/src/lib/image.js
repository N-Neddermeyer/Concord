// Recorta a imagem escolhida no centro, na proporção pedida, e devolve um data URL pequeno
// (avatar, ícone e banner de servidor ficam no banco como data URL).
export function pickImage(width = 256, height = width) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const scale = Math.min(img.width / width, img.height / height);
        const sw = width * scale;
        const sh = height * scale;
        canvas.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, width, height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/webp', 0.85));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Não foi possível ler essa imagem.'));
      };
      img.src = url;
    };
    input.click();
  });
}

// Emoji personalizado: imagens maiores que 128 px são reduzidas (sem cortar) e viram PNG; GIF
// vai como está, para continuar animado. O servidor aceita até 256 KB.
export const MAX_EMOJI_BYTES = 256 * 1024;
const EMOJI_SIDE = 128;

const readDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('Não foi possível ler essa imagem.'));
  reader.readAsDataURL(file);
});

export async function emojiImage(file) {
  if (file.type === 'image/gif') {
    if (file.size > MAX_EMOJI_BYTES) throw new Error(`${file.name}: o GIF precisa ter no máximo 256 KB.`);
    return readDataUrl(file);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`${file.name}: não foi possível ler essa imagem.`));
      el.src = url;
    });
    if (img.width <= EMOJI_SIDE && img.height <= EMOJI_SIDE && file.size <= MAX_EMOJI_BYTES) return await readDataUrl(file);
    const scale = Math.min(1, EMOJI_SIDE / img.width, EMOJI_SIDE / img.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Nome inicial do emoji a partir do arquivo: só letras, números e _ (2 a 32).
export function emojiNameFrom(filename) {
  const name = filename.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\W+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  return name.length >= 2 ? name : `emoji_${name}`.slice(0, 32);
}
