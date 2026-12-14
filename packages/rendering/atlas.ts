// Same-origin and shared by the two renderers, including the replay camera.
// On a slow connection the procedural base materials are immediately playable.
function load(url: string) {
  if (typeof Image === 'undefined') return;
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  return img;
}

export const patrons = load('/arena/seating.webp?v=2');
export const faces = load('/arena/portraits.webp');
export function decoded(img?: HTMLImageElement): img is HTMLImageElement {
  return !!img && img.complete && img.naturalWidth > 0;
}
