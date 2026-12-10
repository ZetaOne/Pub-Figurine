<script lang="ts" module>
  // Simple line icons (24×24, stroke = currentColor), drawn for Pub-Figurine.
  export const ICONS: Record<string, string> = {
    cursor: '<path d="M5 3l14 7-6 2-2 6z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    rect: '<rect x="4" y="5" width="16" height="14" rx="1.5"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="8" ry="6.5"/>',
    arrow: '<path d="M4 20L20 4M11 4h9v9"/>',
    line: '<path d="M4 20L20 4"/>',
    bracket: '<path d="M4 18v-8h16v8"/><path d="M9.5 6.5l1-2 1 2M12.5 6.5l1-2 1 2" stroke-width="1.4"/>',
    colorbar: '<rect x="4" y="9" width="16" height="6" rx="1"/><path d="M8 9v6M12 9v6M16 9v6" opacity=".45"/><path d="M4 18.5v1.5M12 18.5v1.5M20 18.5v1.5"/>',
    command: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10l3 2-3 2M12 15h5"/>',
    keys: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M9.5 10h1M13 10h1M16.5 10h1M6 13.5h1M17 13.5h1M9 14h6" stroke-width="1.6"/>',
    poster: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M4 8h16"/><path d="M7 11h4v4H7zM13 11h4M13 13.5h4M13 16h3M7 18h10" stroke-width="1.3"/>',
    qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2h-2" stroke-width="1.4"/>',
    slide: '<rect x="3" y="6" width="18" height="12" rx="1.5"/><circle cx="10" cy="12" r="3"/><rect x="14" y="9" width="4" height="3" stroke-width="1.3"/>',
    chart: '<path d="M4 4v16h16"/><rect x="7" y="11" width="3" height="6"/><rect x="12.5" y="7" width="3" height="10"/><circle cx="18.5" cy="6" r="1"/>',
    legend: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 15.5h7M9 9h3"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 102.6-6.1M3.5 4v4.5H8"/><path d="M12 7.5V12l3 2"/>',
    stack: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5" /><path d="M3 17.5l9 4.5 9-4.5" opacity=".5"/>',
    grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1"/>',
    crop: '<path d="M6 2v16h16M2 6h16v16"/>',
    undo: '<path d="M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3"/>',
    redo: '<path d="M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3"/>',
    python: '<path d="M8 4h6a3 3 0 013 3v4H9a3 3 0 00-3 3v2H5a2 2 0 01-2-2V9a5 5 0 015-5z"/><path d="M16 20h-6a3 3 0 01-3-3v-4h8a3 3 0 003-3V8h1a2 2 0 012 2v5a5 5 0 01-5 5z"/>',
    export: '<path d="M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4"/>',
    check: '<path d="M5 12l4 4 10-10"/>',
    alert: '<path d="M12 3l10 18H2zM12 10v5M12 18v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    pages: '<rect x="6" y="3" width="13" height="16" rx="1.5"/><path d="M4 7v12a2 2 0 002 2h10"/>',
    zoom: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.5M12 17v.5"/>',
    file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>',
    open: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    save: '<path d="M5 3h11l3 3v13a2 2 0 01-2 2H7a2 2 0 01-2-2z"/><path d="M8 3v5h7M8 21v-6h8v6"/>',
    front: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 4H5a1 1 0 00-1 1v11"/>',
    back: '<rect x="4" y="4" width="12" height="12" rx="1.5"/><path d="M20 8v11a1 1 0 01-1 1H8"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    shapes: '<circle cx="8" cy="8" r="4.5"/><rect x="11" y="11" width="10" height="10" rx="1.5"/>',
    placeholder: '<rect x="3.5" y="4.5" width="17" height="15" rx="2" stroke-dasharray="3 2.5"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    icons: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="12" cy="12" r="4"/><rect x="3" y="3" width="18" height="18" rx="4" opacity=".45"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M3 10h18"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
    refresh: '<path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M3 3l18 18M10.6 5.1A11 11 0 0112 5c6.4 0 10 7 10 7a17 17 0 01-3.2 4M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7a10 10 0 005.4-1.6M9.9 9.9a3 3 0 004.2 4.2"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1.4 0 2-1 2-2 0-1.5-1-1.8-1-3s1-2 2.5-2H18a3 3 0 003-3c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
    clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6"/>',
    swap: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    brush: '<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 1-1 2-2 2 2 2 7 2 9-1 1-1.5 1-3 1-3"/>',
    fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  };
</script>

<script lang="ts">
  let { name, size = 18, stroke = 1.8 }: { name: string; size?: number; stroke?: number } = $props();
</script>

<svg
  class="ic"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true">{@html ICONS[name] ?? ''}</svg
>

<style>
  .ic {
    display: inline-block;
    vertical-align: middle;
    flex: none;
  }
</style>
