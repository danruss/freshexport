// Fixed, local SVG artwork. No icon, font or script CDN during an export.
const art = {
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  out: '<path d="M7 17 18 6M7 6h11v11"/>',
  external:
    '<path d="M14 4h6v6M20 4 10 14m-1-9H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4.5 4.5L20 6"/>',
  shield:
    '<path d="M12 2c-2.9 2-5.1 2.9-8 3v6c0 5.2 2.6 8.7 8 11 5.4-2.3 8-5.8 8-11V5c-2.9-.1-5.1-1-8-3Z"/><path d="m8.5 11.5 2.3 2.3 4.9-5"/>',
  flask:
    '<path d="M8 3h8m-6 0v7L4.3 18.3A1.8 1.8 0 0 0 6 21h12a1.8 1.8 0 0 0 1.7-2.7L14 10V3m-6 11c2.5 1.8 5.6-1.7 8 0"/>',
  box: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/>',
  chat: '<path d="M7 18 3 21V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4zM7 9h10M7 13h6"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  hide: '<path d="M3 3l18 18m-4-4c-1.5 1.2-3 2-5 2-6 0-10-7-10-7s1.5-2.8 4-4.8M10 5.3q1-.3 2-.3c6 0 10 7 10 7s-.8 1.5-2.2 3.1m-10-5.2a3 3 0 0 0 4.3 4.3"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 12h8m-8 4h5"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M10 9v12"/>',
  code: '<path d="M8 3H7q-2 0-2 2v4q0 3-3 3 3 0 3 3v4q0 2 2 2h1m8-18h1q2 0 2 2v4q0 3 3 3-3 0-3 3v4q0 2-2 2h-1"/>',
  github:
    '<path stroke="none" fill="currentColor" d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.8-.25.8-.56v-2.2c-3.26.7-3.94-1.37-3.94-1.37-.54-1.35-1.31-1.71-1.31-1.71-1.07-.73.08-.72.08-.72 1.18.08 1.8 1.21 1.8 1.21 1.04 1.79 2.74 1.27 3.41.97.1-.75.41-1.27.75-1.56-2.6-.29-5.33-1.3-5.33-5.75 0-1.27.46-2.31 1.21-3.13-.12-.3-.52-1.48.12-3.08 0 0 .99-.32 3.2 1.19a11.2 11.2 0 0 1 5.86 0c2.22-1.51 3.21-1.19 3.21-1.19.64 1.6.24 2.78.12 3.08a4.5 4.5 0 0 1 1.21 3.13c0 4.46-2.74 5.45-5.34 5.75.42.37.79 1.08.79 2.18v3.2c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z"/>',
};
export function icon(name) {
  // Own, known names only: never interpolate inherited properties or "undefined".
  if (!Object.hasOwn(art, name)) return '';
  return (
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    art[name] +
    '</svg>'
  );
}
