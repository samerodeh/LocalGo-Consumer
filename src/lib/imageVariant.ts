// The menu's photo host keeps ready-made smaller copies beside every original:
// thumbnail_ (156 px) and small_ (500 px), against originals of 1024 px or more.
// Asking for the copy that fits the frame is most of the difference between a
// menu that fills in slowly and one that is simply there.
const HOST = /^(https:\/\/betterresto\.s3\.[^/]+\/production\/\d+\/)(?:thumbnail_|small_|medium_|large_)?([^/]+)$/;

export type ImageSize = 'thumb' | 'small' | 'full';

export function imageVariant(url: string | null, size: ImageSize): string | null {
  if (!url) return null;
  const match = HOST.exec(url);
  if (!match) return url;
  const [, folder, file] = match;
  return `${folder}${size === 'thumb' ? 'thumbnail_' : size === 'small' ? 'small_' : ''}${file}`;
}

/** The copy that stays sharp for a frame this wide, in layout points. */
export function sizeForWidth(width: number): ImageSize {
  return width <= 56 ? 'thumb' : 'small';
}
