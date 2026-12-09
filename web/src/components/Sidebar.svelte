<script lang="ts">
  import { getAsset, previewSource } from '../lib/assets';
  import { pathOf } from '../lib/groups';
  import { computeLabels } from '../lib/layout';
  import type { Item } from '../lib/model';
  import { duplicateIssues } from '../lib/duplicates';
  import { dupState } from '../lib/dupState.svelte';
  import { preflight } from '../lib/preflight';
  import { plainText, renderPage } from '../lib/render';
  import { editor } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  const issues = $derived.by(() => {
    editor.assetVersion; // re-check once image data has loaded
    dupState.version; // and when the background duplicate search reports
    return [...preflight(editor.project), ...duplicateIssues(editor.project)];
  });
  const counts = $derived({
    error: issues.filter((i) => i.level === 'error').length,
    warn: issues.filter((i) => i.level === 'warn').length,
  });
  const sel = $derived(new Set(editor.selection));
  const labels = $derived(computeLabels(editor.page, editor.project.style.labelFormat));

  function thumb(i: number): string {
    editor.assetVersion;
    return renderPage(editor.project.pages[i], editor.project, { mode: 'preview', source: (it) => previewSource(it, editor.project.style.fontFamily) });
  }

  function goto(i: (typeof issues)[number]) {
    editor.pageIndex = i.pageIndex;
    editor.selection = i.itemId ? [i.itemId] : [];
  }

  const ICON: Record<Item['type'], string> = {
    image: 'image',
    placeholder: 'placeholder',
    text: 'text',
    rect: 'rect',
    ellipse: 'ellipse',
    line: 'line',
    arrow: 'arrow',
    bracket: 'bracket',
    colorbar: 'colorbar',
    icon: 'icons',
  };

  function layerName(it: Item): string {
    const l = labels.get(it.id);
    const pre = l ? `${l} · ` : '';
    if (it.type === 'image') return pre + (getAsset(it.assetId)?.meta.name ?? editor.project.assets[it.assetId]?.name ?? 'Image');
    if (it.type === 'placeholder') return pre + 'Empty panel';
    if (it.type === 'text') return plainText(it.text).split('\n')[0].slice(0, 40) || 'Text';
    if (it.type === 'colorbar') return `Colour bar · ${it.label || it.cmap}`;
    if (it.type === 'icon') return `Icon · ${it.name}`;
    if (it.type === 'bracket') return `Bracket ${it.text ?? ''}`.trim();
    return { rect: 'Box', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow' }[it.type];
  }

  function pick(e: MouseEvent, id: string) {
    if (e.shiftKey) editor.select(sel.has(id) ? editor.selection.filter((x) => x !== id) : [...editor.selection, id]);
    else editor.select([id]);
  }
</script>

<div class="side">
  <section>
    <h3>Pages <button class="hplus" title="New page" aria-label="New page" onclick={() => editor.addPage()}><Icon name="plus" size={15} /></button></h3>
    {#each editor.project.pages as p, i (p.id)}
      <div class="page" class:current={i === editor.pageIndex}>
        <button class="name" onclick={() => { editor.pageIndex = i; editor.selection = []; }}>
          <span class="thumb" style:aspect-ratio="{p.widthMm} / {p.heightMm}">{@html thumb(i)}</span>
          <span class="txt"><b>{p.name}</b><small>{+p.widthMm.toFixed(1)} × {+p.heightMm.toFixed(1)} mm</small></span>
        </button>
        <div class="acts">
          <button class="icon" title="Duplicate page" aria-label="Duplicate page" onclick={() => editor.addPage(p)}><Icon name="copy" size={14} /></button>
          <button class="icon" title="Delete page" aria-label="Delete page" disabled={editor.project.pages.length < 2} onclick={() => confirm(`Delete ${p.name}?`) && editor.deletePage(i)}><Icon name="trash" size={14} /></button>
        </div>
      </div>
    {/each}
  </section>

  <section>
    <h3>Layers <span class="count">{editor.page.items.length}</span></h3>
    {#if !editor.page.items.length}<p class="empty">Nothing here yet — add images or create a panel grid.</p>{/if}
    <div class="layers">
      {#each [...editor.page.items].reverse() as it (it.id)}
        <div class="lrow" class:hid={it.hidden}>
          <button class="layer" class:on={sel.has(it.id)} onclick={(e) => pick(e, it.id)} title={layerName(it)}>
            <Icon name={ICON[it.type]} size={15} />
            <span>{layerName(it)}</span>
            {#if it.type === 'image' && it.link}<i class="linked" title="Follows {it.link.path} in the linked folder"><Icon name="link" size={13} /></i>{/if}
            {#if pathOf(it).length}<i class="grp" title="In {pathOf(it).length > 1 ? `${pathOf(it).length} nested groups` : 'a group'} (Ctrl+Shift+G to ungroup)">group{pathOf(it).length > 1 ? ` ×${pathOf(it).length}` : ''}</i>{/if}
            {#if it.locked}<Icon name="lock" size={13} />{/if}
          </button>
          <button class="eye" title={it.hidden ? 'Show (hidden items are not exported)' : 'Hide'} aria-label={it.hidden ? 'Show layer' : 'Hide layer'} onclick={() => { it.hidden = !it.hidden || undefined; if (it.hidden) editor.selection = editor.selection.filter((x) => x !== it.id); editor.commit(); }}>
            <Icon name={it.hidden ? 'eye-off' : 'eye'} size={14} />
          </button>
        </div>
      {/each}
    </div>
  </section>

  <section>
    <h3>
      Preflight
      {#if counts.error}<span class="badge err">{counts.error}</span>{/if}
      {#if counts.warn}<span class="badge warn">{counts.warn}</span>{/if}
    </h3>
    {#if dupState.pending}<p class="note">Searching for reused panels at any angle… ({dupState.pending})</p>{/if}
    {#if !issues.length}
      <p class="ok"><Icon name="check" size={15} /> No problems found.</p>
    {/if}
    {#each issues as is, k (k)}
      <button class="issue {is.level}" onclick={() => goto(is)}>
        <Icon name={is.level === 'error' ? 'error' : is.level === 'warn' ? 'alert' : 'info'} size={15} />
        <span>{is.message}</span>
      </button>
    {/each}
  </section>
</div>

<style>
  .note {
    font-size: 11.5px;
    color: var(--muted, #667);
    margin: 0 0 6px;
  }
  .grp {
    font: 700 9.5px/1 system-ui, sans-serif;
    font-style: normal;
    letter-spacing: 0.02em;
    color: var(--accent);
    border: 1px solid currentColor;
    border-radius: 3px;
    padding: 1px 3px;
  }
  .linked {
    color: var(--accent);
    display: inline-flex;
    font-style: normal;
  }
  .lrow {
    display: flex;
    align-items: center;
  }
  .lrow .layer {
    flex: 1;
    min-width: 0;
  }
  .eye {
    border: none;
    background: transparent;
    padding: 4px 6px;
    color: #b4b6c4;
    opacity: 0;
    display: inline-flex;
  }
  .lrow:hover .eye,
  .lrow.hid .eye {
    opacity: 1;
  }
  .lrow.hid .eye {
    color: var(--accent);
  }
  .lrow.hid .layer {
    opacity: 0.5;
  }
  .side {
    padding: 6px 0;
  }
  section {
    padding: 12px 14px;
    border-bottom: 1px solid #f2f1f6;
  }
  h3 {
    font-size: 13px;
    font-weight: 700;
    margin: 0 0 8px;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .hplus {
    margin-left: auto;
    border: none;
    background: transparent;
    color: var(--accent);
    padding: 2px 4px;
  }
  .count {
    margin-left: auto;
    font-weight: 400;
    font-size: 11px;
    color: var(--muted);
  }
  .page {
    position: relative;
    margin-bottom: 6px;
  }
  .page .name {
    width: 100%;
    display: flex;
    gap: 10px;
    align-items: center;
    text-align: left;
    border: 1px solid transparent;
    background: transparent;
    padding: 6px;
    border-radius: 12px;
  }
  .page.current .name {
    background: var(--accent-soft);
    border-color: var(--accent-ring);
  }
  .thumb {
    width: 72px;
    max-height: 54px;
    flex: none;
    background: #fff;
    border-radius: 5px;
    overflow: hidden;
    box-shadow: 0 0 0 1px #ebeaf1;
    display: block;
  }
  .thumb :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .txt {
    display: flex;
    flex-direction: column;
    min-width: 0;
    font-size: 12.5px;
  }
  .txt b {
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  small {
    color: var(--muted);
    font-size: 11px;
  }
  .acts {
    position: absolute;
    right: 6px;
    top: 6px;
    display: none;
    gap: 2px;
  }
  .page:hover .acts {
    display: flex;
  }
  .icon {
    background: #fff;
    border: 1px solid var(--line);
    padding: 3px 5px;
    border-radius: 7px;
    color: var(--muted);
  }
  .layers {
    display: flex;
    flex-direction: column;
    gap: 1px;
    max-height: 260px;
    overflow: auto;
  }
  .layer {
    display: flex;
    align-items: center;
    gap: 8px;
    border: none;
    background: transparent;
    padding: 6px 8px;
    border-radius: 9px;
    font-size: 12.5px;
    color: #3e4256;
    text-align: left;
  }
  .layer span {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .layer:hover {
    background: #f6f5fa;
    border: none;
  }
  .layer.on {
    background: var(--accent-soft);
    color: var(--accent-hover);
  }
  .empty {
    font-size: 12px;
    color: var(--muted);
    margin: 0;
  }
  .issue {
    display: flex;
    gap: 8px;
    text-align: left;
    width: 100%;
    font-size: 12px;
    background: transparent;
    border: none;
    padding: 5px 6px;
    line-height: 1.35;
    border-radius: 8px;
  }
  .issue:hover {
    background: #f6f5fa;
    border: none;
  }
  .issue.error {
    color: #c81e3a;
  }
  .issue.warn {
    color: #b45309;
  }
  .issue.info {
    color: var(--blue);
  }
  .issue :global(.ic) {
    margin-top: 1px;
  }
  .badge {
    color: white;
    border-radius: 9px;
    padding: 0 7px;
    font-size: 11px;
    font-weight: 700;
  }
  .badge.err {
    background: #dc2650;
    margin-left: auto;
  }
  .badge.warn {
    background: linear-gradient(90deg, #f59e0b, #f97316);
  }
  .badge.err + .badge.warn {
    margin-left: 0;
  }
  h3 > .badge.warn:first-of-type {
    margin-left: auto;
  }
  .ok {
    font-size: 12px;
    color: #15803d;
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 0;
  }
</style>
