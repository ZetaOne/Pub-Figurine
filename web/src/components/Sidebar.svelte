<script lang="ts">
  import { preflight } from '../lib/preflight';
  import { editor } from '../lib/store.svelte';

  const issues = $derived(preflight(editor.project));
  const counts = $derived({
    error: issues.filter((i) => i.level === 'error').length,
    warn: issues.filter((i) => i.level === 'warn').length,
  });

  function goto(i: (typeof issues)[number]) {
    editor.pageIndex = i.pageIndex;
    editor.selection = i.itemId ? [i.itemId] : [];
  }
</script>

<div class="side">
  <section>
    <h3>Pages</h3>
    {#each editor.project.pages as p, i (p.id)}
      <div class="page" class:current={i === editor.pageIndex}>
        <button class="name" onclick={() => { editor.pageIndex = i; editor.selection = []; }}>
          {p.name}
          <small>{+p.widthMm.toFixed(1)} × {+p.heightMm.toFixed(1)} mm</small>
        </button>
        <button class="icon" title="Duplicate page" onclick={() => editor.addPage(p)}>⧉</button>
        <button class="icon" title="Delete page" disabled={editor.project.pages.length < 2} onclick={() => confirm(`Delete ${p.name}?`) && editor.deletePage(i)}>✕</button>
      </div>
    {/each}
    <button class="add" onclick={() => editor.addPage()}>+ New page</button>
  </section>

  <section>
    <h3>
      Preflight
      {#if counts.error}<span class="badge err">{counts.error}</span>{/if}
      {#if counts.warn}<span class="badge warn">{counts.warn}</span>{/if}
    </h3>
    {#if !issues.length}
      <p class="ok">✓ No problems found.</p>
    {/if}
    {#each issues as is, k (k)}
      <button class="issue {is.level}" onclick={() => goto(is)}>
        <span class="dot"></span>{is.message}
      </button>
    {/each}
  </section>
</div>

<style>
  .side {
    padding: 8px 10px;
  }
  section {
    margin-bottom: 14px;
  }
  h3 {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin: 4px 0 8px;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .page {
    display: flex;
    gap: 2px;
    margin-bottom: 2px;
  }
  .page .name {
    flex: 1;
    text-align: left;
    display: flex;
    flex-direction: column;
    border: 1px solid transparent;
    background: transparent;
  }
  .page.current .name {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  small {
    color: var(--muted);
    font-size: 10px;
  }
  .icon {
    background: transparent;
    border: none;
    padding: 2px 6px;
  }
  .add {
    width: 100%;
    margin-top: 4px;
  }
  .issue {
    display: flex;
    gap: 6px;
    text-align: left;
    width: 100%;
    font-size: 11.5px;
    background: transparent;
    border: none;
    padding: 4px 2px;
    line-height: 1.35;
  }
  .issue:hover {
    background: #f3f4f6;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-top: 4px;
  }
  .error .dot {
    background: #dc2626;
  }
  .warn .dot {
    background: #f59e0b;
  }
  .info .dot {
    background: #3b82f6;
  }
  .badge {
    color: white;
    border-radius: 8px;
    padding: 0 6px;
    font-size: 10px;
  }
  .badge.err {
    background: #dc2626;
  }
  .badge.warn {
    background: #f59e0b;
  }
  .ok {
    font-size: 12px;
    color: #16a34a;
  }
</style>
