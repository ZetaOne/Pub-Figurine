<script lang="ts">
  import { draftLegend, legendHtml, legendPlain } from '../lib/legend';
  import { download, safeName } from '../lib/project';
  import { editor } from '../lib/store.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const page = $derived(editor.page);
  let text = $state(editor.page.legend ?? '');
  const words = $derived(legendPlain(text).split(/\s+/).filter(Boolean).length);

  function draft(mode: 'replace' | 'append') {
    const d = draftLegend($state.snapshot(editor.project) as typeof editor.project, editor.pageIndex);
    text = mode === 'append' && text.trim() ? `${text.trim()}\n\n${d}` : d;
    save();
  }
  function save() {
    if ((page.legend ?? '') === text) return;
    page.legend = text || undefined;
    editor.commit();
  }
  async function copy() {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([legendPlain(text)], { type: 'text/plain' }),
          'text/html': new Blob([legendHtml(text)], { type: 'text/html' }),
        }),
      ]);
    } catch {
      await navigator.clipboard.writeText(legendPlain(text));
    }
    editor.flash('Legend copied — paste it into your manuscript (bold and italics are kept in Word and Google Docs)');
  }
  function close() {
    save();
    onclose();
  }
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Figure legend">
    <div class="top">
      <h2>Figure legend · {page.name}</h2>
      <span class="wc" class:long={words > 300} title="Many journals limit legends to 200–350 words">{words} words</span>
    </div>
    <p class="hint">Kept with the figure, not drawn on it. <code>**bold**</code>, <code>*italic*</code>, blank line = new paragraph. The draft lists each panel, the scale bars and how images were adjusted — check every line.</p>
    <div class="cols">
      <textarea bind:value={text} onchange={save} spellcheck="true" placeholder="Write the legend, or start from a draft…"></textarea>
      <div class="preview" aria-label="Preview">{#if text.trim()}{@html legendHtml(text)}{:else}<p class="muted">Preview</p>{/if}</div>
    </div>
    <div class="actions">
      <button onclick={() => draft(text.trim() ? 'append' : 'replace')} title="Panel lines, scale bars, statistics key and image-processing notes from the figure">{text.trim() ? 'Add draft below' : 'Draft from figure'}</button>
      {#if text.trim()}<button onclick={() => confirm('Replace the legend with a fresh draft?') && draft('replace')}>Redraft</button>{/if}
      <span class="grow"></span>
      <button onclick={() => download(text, `${safeName(editor.project.name)}-${safeName(page.name)}-legend.md`, 'text/markdown')} disabled={!text.trim()}>Download .md</button>
      <button onclick={copy} disabled={!text.trim()}>Copy</button>
      <button class="primary" onclick={close}>Done</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(17, 24, 39, 0.45);
    display: grid;
    place-items: center;
    z-index: 50;
  }
  .dialog {
    background: var(--panel);
    border-radius: 12px;
    padding: 20px 22px;
    width: min(980px, 94vw);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  .top {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }
  h2 {
    margin: 0;
    font-size: 17px;
    flex: 1;
  }
  .wc {
    font-size: 12px;
    color: var(--muted);
  }
  .wc.long {
    color: #b3261e;
    font-weight: 700;
  }
  .hint {
    font-size: 12px;
    color: var(--muted);
    margin: 6px 0 12px;
  }
  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    height: min(52vh, 480px);
  }
  textarea {
    resize: none;
    font: 13px/1.5 'Cousine', monospace;
    height: 100%;
    box-sizing: border-box;
  }
  .preview {
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 4px 14px;
    font: 13px/1.55 'Arimo', sans-serif;
    background: #fcfcfe;
  }
  .muted {
    color: var(--muted);
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 14px;
  }
  .grow {
    flex: 1;
  }
</style>
