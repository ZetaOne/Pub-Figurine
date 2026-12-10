<script lang="ts" module>
  export interface Command {
    id: string;
    label: string;
    group: string;
    keys?: string;
    run: () => void;
    when?: () => boolean;
  }

  /** Subsequence match score (higher is better), or -1. Word starts and runs score more. */
  export function score(q: string, text: string): number {
    if (!q) return 0;
    const t = text.toLowerCase();
    let s = 0, j = 0, run = 0;
    for (const ch of q.toLowerCase()) {
      if (ch === ' ') { run = 0; continue; }
      const k = t.indexOf(ch, j);
      if (k < 0) return -1;
      run = k === j ? run + 1 : 1;
      s += run * 2 + (k === 0 || /[\s·\-–(]/.test(t[k - 1]) ? 6 : 0) - Math.min(3, k - j) * 0.5;
      j = k + 1;
    }
    return s - t.length * 0.02;
  }
</script>

<script lang="ts">
  import { keyStyle } from '../lib/keyStyle.svelte';
  import { keyLabel } from '../lib/shortcuts';
  let { commands, onclose }: { commands: Command[]; onclose: () => void } = $props();
  let q = $state('');
  let at = $state(0);
  let input: HTMLInputElement;
  let listEl = $state<HTMLDivElement>();
  const recent = JSON.parse(localStorage.getItem('pubfig.cmdRecent') ?? '[]') as string[];

  const shown = $derived.by(() => {
    const avail = commands.filter((c) => !c.when || c.when());
    const rank = (c: Command) => (recent.includes(c.id) ? recent.indexOf(c.id) : 99);
    if (!q.trim()) return [...avail].sort((a, b) => rank(a) - rank(b)).slice(0, 60);
    return avail
      .map((c) => ({ c, s: Math.max(score(q, c.label), score(q, `${c.group} ${c.label}`) - 2) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 60)
      .map((x) => x.c);
  });

  $effect(() => {
    q;
    at = 0;
  });
  $effect(() => {
    listEl?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  });

  function run(c: Command | undefined) {
    if (!c) return;
    localStorage.setItem('pubfig.cmdRecent', JSON.stringify([c.id, ...recent.filter((r) => r !== c.id)].slice(0, 8)));
    onclose();
    setTimeout(c.run, 0);
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(shown.length - 1, at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); onclose(); }
    e.stopPropagation();
  }
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="pal" role="dialog" aria-modal="true" aria-label="Command palette">
    <!-- svelte-ignore a11y_autofocus -->
    <input bind:this={input} bind:value={q} onkeydown={key} placeholder="Type a command… (e.g. legend, deuter, bracket, export)" autofocus aria-label="Command" />
    <div class="list" bind:this={listEl} role="listbox">
      {#each shown as c, i (c.id)}
        <button class="item" class:on={i === at} role="option" aria-selected={i === at} onmousemove={() => (at = i)} onclick={() => run(c)}>
          <span class="grp">{c.group}</span>
          <span class="lbl">{c.label}</span>
          {#if c.keys}<kbd>{keyLabel(c.keys, keyStyle.mac)}</kbd>{/if}
        </button>
      {:else}
        <p class="none">No matching command</p>
      {/each}
    </div>
    <div class="foot">↑↓ choose · Enter run · Esc close · Ctrl+K opens this anywhere</div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(17, 24, 39, 0.35);
    z-index: 70;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding-top: 12vh;
  }
  .pal {
    width: min(620px, 92vw);
    background: #fff;
    border-radius: 14px;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.32);
    overflow: hidden;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    border: none;
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    font-size: 16px;
    padding: 16px 18px;
    box-shadow: none !important;
  }
  .list {
    max-height: 52vh;
    overflow: auto;
    padding: 6px;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    border: none;
    background: none;
    text-align: left;
    padding: 8px 10px;
    border-radius: 8px;
  }
  .item.on {
    background: var(--accent-soft);
  }
  .grp {
    flex: none;
    width: 74px;
    font-size: 11px;
    color: var(--muted);
  }
  .lbl {
    flex: 1;
    font-size: 13.5px;
  }
  kbd {
    font: 11px 'Cousine', monospace;
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: 5px;
    padding: 1px 6px;
  }
  .none {
    color: var(--muted);
    font-size: 13px;
    padding: 10px;
  }
  .foot {
    border-top: 1px solid var(--line);
    font-size: 11px;
    color: var(--muted);
    padding: 7px 14px;
  }
</style>
