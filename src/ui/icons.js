/**
 * Minimal inline SVG icon registry matching Material Outlined / Momo chrome icons.
 */

const PATHS = {
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  edit: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  visibility: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  more_vert: '<circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  chevron_left: '<path d="m15 18-6-6 6-6"/>',
  chevron_right: '<path d="m9 18 6-6-6-6"/>',
  arrow_back: '<path d="M19 12H5m6 6-6-6 6-6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  description: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M8.5 16v-4h1.6a1.3 1.3 0 0 1 0 2.6H8.5m4.5 1.4v-4h1.2a1.8 1.8 0 0 1 0 3.6H13Z"/>',
  notes: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  format_bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7Zm0 7h7a3.5 3.5 0 0 1 0 7H7Z"/>',
  format_italic: '<path d="M14 5h5M5 19h5M15 5 9 19"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  data_object: '<path d="M9 5H7a2 2 0 0 0-2 2v3a2 2 0 0 1-2 2 2 2 0 0 1 2 2v3a2 2 0 0 0 2 2h2m6-14h2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0-2 2v3a2 2 0 0 1-2 2h-2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1.4l2.1-2.1a5 5 0 0 0-7.1-7.1l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.1-.4L4.8 12.7a5 5 0 0 0 7.1 7.1l1.2-1.2"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5-9 10"/>',
  check_box: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8.5 12.2 2.4 2.4 4.8-5.2"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
  invert_colors: '<path d="M12 2.7 6.3 8.4a8 8 0 1 0 11.4 0Z"/><path d="M12 2.7v17.6a8 8 0 0 1-5.7-13.6Z" fill="currentColor" stroke="none"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  wifi_off: '<path d="M2 2 22 22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 13a10 10 0 0 1 5.2-2.6m4.8.4a10 10 0 0 1 4 2.2"/><path d="M1.5 9.5a15 15 0 0 1 5.1-3.3m4.5-1.1a15 15 0 0 1 11.4 4.4"/><circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none"/>',
  zoom_in: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8M11 8v6M8 11h6"/>',
  zoom_out: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8M8 11h6"/>',
  text_decrease: '<path d="M3 17 7.5 6 12 17M4.4 13.8h6.2M15 12h6"/>',
  text_increase: '<path d="M2.5 17 7 6l4.5 11M3.9 13.8h6.2M14.5 12h6M17.5 9v6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0 2 5.3M20 4v7h-7"/>',
};

export function iconSvg(name, size = 20) {
  const body = PATHS[name] || '';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
