<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Command } from './CommandPalette.svelte';
  import { COMMAND_TAGS, contextOf, ENTRIES, howFor, keysFor, match, relevance, searchText, type Entry, type Situation, type Tag } from '../lib/shortcuts';
  import { keyStyle, setMacKeys } from '../lib/keyStyle.svelte';
  import { canPinVideo, canPinWindow } from '../lib/popout';
  import { drawMiniView } from '../lib/miniview';

  let {
    getCommands,
    getSituation,
    forward,
    kind = 'popup',
    setOnTop,
  }: {
    getCommands: () => Command[];
    getSituation: () => Situation;
    forward: (e: KeyboardEvent) => void;
    /** 'pip': a window that stays above all others; 'popup': a normal window. */
    kind?: 'pip' | 'popup';
    setOnTop?: (on: boolean) => Promise<boolean>;
  } = $props();

  // Safari and others without on-top page windows: float a small picture of "Right now" instead.
  let mini = $state(false);
  let miniVideo: HTMLVideoElement | null = null;
  let miniCanvas: HTMLCanvasElement | null = null;
  async function toggleMini() {
    const doc = root!.ownerDocument;
    if (mini && doc.pictureInPictureElement) {
      await doc.exitPictureInPicture();
      return;
    }
    miniCanvas ??= doc.createElement('canvas');
    miniCanvas.width = 720;
    miniCanvas.height = 440;
    drawMiniView(miniCanvas, ctx.summary, now, keyStyle.mac);
    if (!miniVideo) {
      miniVideo = doc.createElement('video');
      miniVideo.muted = true;
      miniVideo.playsInline = true;
      miniVideo.srcObject = miniCanvas.captureStream();
      miniVideo.addEventListener('leavepictureinpicture', () => (mini = false));
      // Some browsers only float a video that is in the page.
      Object.assign(miniVideo.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', bottom: '0' });
      doc.body.append(miniVideo);
    }
    try {
      await miniVideo.play();
      await miniVideo.requestPictureInPicture();
      mini = true;
    } catch {
      mini = false;
    }
  }
  // Keep the mini view current.
  $effect(() => {
    const s = ctx.summary, rows = now, mac = keyStyle.mac;
    if (mini && miniCanvas) drawMiniView(miniCanvas, s, rows, mac);
  });
  const pinTitle = $derived(
    kind === 'pip'
      ? 'Stays above all other windows. Click for a normal window instead.'
      : canPinWindow()
        ? 'Keep this window above all other windows (reopens it as a floating window)'
        : canPinVideo()
          ? 'Float a small view of “Right now” above all other windows (this browser cannot keep a full window on top)'
          : 'This browser cannot keep windows on top. Chrome and Edge can.',
  );
  let pinHint = $state('');
  async function pin() {
    pinHint = '';
    if (kind === 'pip') setOnTop?.(false);
    else if (canPinWindow()) {
      if (!(await setOnTop?.(true))) pinHint = 'Press Keys once in the figure window: it opens on top from now on.';
    } else if (canPinVideo()) toggleMini();
  }

  interface Row extends Entry {
    run?: () => void;
    enabled: boolean;
  }

  let q = $state('');
  let at = $state(-1);
  let root = $state<HTMLDivElement>();
  let list = $state<HTMLDivElement>();
  let search = $state<HTMLInputElement>();
  let pausedUntil = 0;
  let ran = $state('');

  const ctx = $derived(contextOf(getSituation()));

  /** Shortcut rows, then every palette command no shortcut row already covers. */
  const rows = $derived.by((): Row[] => {
    const cmds = getCommands();
    const byId = new Map(cmds.map((c) => [c.id, c]));
    const covered = new Set(ENTRIES.map((e) => e.cmd).filter(Boolean));
    const out: Row[] = ENTRIES.map((e) => {
      const c = e.cmd ? byId.get(e.cmd) : undefined;
      return { ...e, run: c?.run, enabled: !c || !c.when || c.when() };
    });
    for (const c of cmds) {
      if (covered.has(c.id)) continue;
      const group = c.group === 'Go to' ? 'Go to page' : `Commands · ${c.group}`;
      out.push({ id: `c-${c.id}`, title: c.label, group, keys: c.keys ? [c.keys] : undefined, cmd: c.id, tags: COMMAND_TAGS[c.id], run: c.run, enabled: !c.when || c.when() });
    }
    return out;
  });

  const scored = $derived(rows.map((r) => ({ r, rel: relevance(r.tags, ctx.tags) })));
  /** The few that fit best right now. */
  const now = $derived(
    scored
      .filter((s) => s.rel > 0 && s.r.enabled)
      .sort((a, b) => b.rel - a.rel)
      .slice(0, 5)
      .map((s) => s.r),
  );
  const groups = $derived.by(() => {
    const m = new Map<string, { r: Row; rel: number }[]>();
    for (const s of scored) (m.get(s.r.group) ?? m.set(s.r.group, []).get(s.r.group)!).push(s);
    return [...m];
  });
  const found = $derived.by(() => {
    if (!q.trim()) return [];
    return scored
      .map((s) => ({ ...s, m: match(q, searchText(s.r)) }))
      .filter((s) => s.m >= 0)
      .sort((a, b) => b.m + b.rel * 0.3 - (a.m + a.rel * 0.3))
      .slice(0, 40)
      .map((s) => s.r);
  });
  /** Rows the keyboard moves through. */
  const nav = $derived(q.trim() ? found : [...now, ...scored.map((s) => s.r)]);

  /** The group holding the best-fitting rows. */
  const bestGroup = $derived.by(() => {
    const best = groups.map(([g, rs]) => [g, Math.max(0, ...rs.map((s) => s.rel))] as const).sort((a, b) => b[1] - a[1])[0];
    return best && best[1] > 0 ? best[0] : '';
  });
  function follow(smooth: boolean) {
    if (q.trim() || !list || !bestGroup || Date.now() < pausedUntil) return;
    const el = list.querySelector<HTMLElement>(`[data-group="${CSS.escape(bestGroup)}"]`);
    if (el) list.scrollTo({ top: list.scrollTop + el.getBoundingClientRect().top - list.getBoundingClientRect().top, behavior: smooth ? 'smooth' : 'auto' });
  }
  // Follow the work: scroll the full list to the group that fits best.
  $effect(() => {
    void ctx.tags.join();
    void bestGroup;
    tick().then(() => follow(true));
  });

  function run(r: Row) {
    if (!r.run || !r.enabled) return;
    r.run();
    ran = r.id;
    setTimeout(() => ran === r.id && (ran = ''), 1200);
  }

  onMount(() => {
    const doc = root!.ownerDocument;
    const win = doc.defaultView!;
    const key = (e: KeyboardEvent) => {
      const inSearch = e.target === search;
      if (e.key === '/' && !inSearch) {
        e.preventDefault();
        search?.focus();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        at = Math.max(0, Math.min(nav.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
        tick().then(() => doc.querySelector('.row.at')?.scrollIntoView({ block: 'nearest' }));
        return;
      }
      if (e.key === 'Enter' && at >= 0 && nav[at]) {
        e.preventDefault();
        run(nav[at]);
        return;
      }
      if (e.key === 'Escape' && inSearch && q) {
        q = '';
        return;
      }
      if (inSearch && !(e.ctrlKey || e.metaKey)) return;
      // Everything else works on the figure, as if pressed there.
      if (e.ctrlKey || e.metaKey || ['Delete', 'Backspace', 'Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
      forward(e);
    };
    const pause = () => (pausedUntil = Date.now() + 5000);
    doc.addEventListener('keydown', key);
    list?.addEventListener('wheel', pause, { passive: true });
    list?.addEventListener('touchmove', pause, { passive: true });
    win.focus();
    // A new window lays itself out a moment after opening.
    const t = setTimeout(() => follow(false), 250);
    return () => {
      clearTimeout(t);
      doc.removeEventListener('keydown', key);
    };
  });

  $effect(() => {
    void q;
    at = -1;
  });
  const isAt = (r: Row) => at >= 0 && nav[at] === r;
  const hot = (tags: Tag[] | undefined) => relevance(tags, ctx.tags) > 0;
</script>

{#snippet row(r: Row, pinned = false)}
  <button
    class="row"
    class:hot={!pinned && hot(r.tags)}
    class:at={isAt(r)}
    class:off={!r.enabled}
    class:can={!!r.run && r.enabled}
    class:ran={ran === r.id}
    disabled={!r.run || !r.enabled}
    title={!r.run ? r.how ?? 'Press the keys in the figure window (or here)' : r.enabled ? 'Click to do it now' : 'Not available right now'}
    onclick={() => run(r)}
  >
    <span class="t">{r.title}</span>
    <span class="k">
      {#if r.keys}{#each keysFor(r.keys, keyStyle.mac)! as k, i (k)}{#if i}<i>or</i>{/if}<kbd>{k}</kbd>{/each}{/if}
      {#if r.how}<em>{howFor(r.how, keyStyle.mac)}</em>{/if}
      {#if ran === r.id}<b class="done">Done</b>{/if}
    </span>
  </button>
{/snippet}

<div class="sw" bind:this={root}>
  <header>
    <div class="title">
      <span class="logo">⌨</span> Shortcuts
      <button class="pin" class:on={kind === 'pip' || mini} onclick={pin} disabled={kind !== 'pip' && !canPinWindow() && !canPinVideo()} title={pinTitle} aria-pressed={kind === 'pip' || mini}>📌 On top</button>
      <span class="os" role="group" aria-label="Key names">
        <button class:on={keyStyle.mac} onclick={() => setMacKeys(true)} title={keyStyle.detected ? 'Mac keys (detected)' : 'Show Mac keys (⌘ ⌥ ⇧)'}>Mac</button>
        <button class:on={!keyStyle.mac} onclick={() => setMacKeys(false)} title={!keyStyle.detected ? 'Windows / Linux keys (detected)' : 'Show Windows / Linux keys (Ctrl, Alt)'}>Win / Linux</button>
      </span>
    </div>
    {#if pinHint}<div class="hint">📌 {pinHint}</div>{/if}
    <div class="now" aria-live="polite"><span class="dot"></span>{ctx.summary}</div>
    <input bind:this={search} bind:value={q} type="search" placeholder="Search shortcuts and actions   ( / )" aria-label="Search shortcuts" />
  </header>
  {#if q.trim()}
    <div class="list" bind:this={list}>
      {#each found as r (r.id)}{@render row(r)}{:else}<p class="empty">Nothing matches “{q}”.</p>{/each}
    </div>
  {:else}
    {#if now.length}
      <section class="pinned">
        <h4>Right now</h4>
        {#each now as r (r.id)}{@render row(r, true)}{/each}
      </section>
    {/if}
    <div class="list" bind:this={list}>
      {#each groups as [g, rs] (g)}
        <section data-group={g}>
          <h4>{g}</h4>
          {#each rs as s (s.r.id)}{@render row(s.r)}{/each}
        </section>
      {/each}
    </div>
  {/if}
  <footer>Click a row to do it · ↑ ↓ Enter · keys pressed here act on the figure</footer>
</div>

<style>
  .sw {
    display: flex;
    flex-direction: column;
    height: 100vh;
    font: 13px/1.35 system-ui, sans-serif;
    color: #1f2937;
    background: #fbfbfd;
  }
  header {
    padding: 10px 12px 8px;
    border-bottom: 1px solid #e6e7ec;
    background: linear-gradient(135deg, #2b3a8c, #c2185b);
    color: #fff;
  }
  .title {
    font-weight: 700;
    font-size: 14px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .hint {
    margin-top: 6px;
    font-size: 11.5px;
    background: rgba(255, 255, 255, 0.95);
    color: #7a1240;
    border-radius: 6px;
    padding: 4px 8px;
  }
  .pin {
    margin-left: auto;
    border: 1px solid rgba(255, 255, 255, 0.5);
    background: none;
    color: #fff;
    font: 600 11px system-ui, sans-serif;
    padding: 2px 8px;
    border-radius: 999px;
    cursor: pointer;
    height: auto;
    opacity: 0.85;
  }
  .pin.on {
    background: #fff;
    color: #c2185b;
    opacity: 1;
  }
  .pin:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .os {
    margin-left: 6px;
    display: flex;
    background: rgba(255, 255, 255, 0.18);
    border-radius: 999px;
    padding: 2px;
  }
  .os button {
    border: 0;
    background: none;
    color: #fff;
    font: 600 11px system-ui, sans-serif;
    padding: 2px 9px;
    border-radius: 999px;
    cursor: pointer;
    height: auto;
  }
  .os button.on {
    background: #fff;
    color: #2b3a8c;
  }
  .logo {
    font-size: 16px;
  }
  .now {
    margin: 6px 0 8px;
    font-size: 12px;
    opacity: 0.95;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #7cf29a;
    box-shadow: 0 0 0 3px rgba(124, 242, 154, 0.25);
  }
  input {
    width: 100%;
    box-sizing: border-box;
    border: 0;
    border-radius: 8px;
    padding: 7px 10px;
    font: inherit;
    color: #111;
    background: #fff;
  }
  .pinned {
    max-height: 34vh;
    overflow: auto;
    flex: none;
    padding: 6px 8px 8px;
    background: #fff6fa;
    border-bottom: 1px solid #f1d7e3;
  }
  .list {
    flex: 1;
    overflow: auto;
    padding: 4px 8px 12px;
    position: relative;
  }
  h4 {
    margin: 10px 4px 4px;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #6b7280;
  }
  .pinned h4 {
    color: #c2185b;
    margin-top: 2px;
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
    text-align: left;
    border: 1px solid transparent;
    background: none;
    border-radius: 8px;
    padding: 6px 8px;
    font: inherit;
    color: inherit;
    cursor: default;
    height: auto;
  }
  .row.can {
    cursor: pointer;
  }
  .row.can:hover {
    background: #eef0fb;
  }
  .row:disabled {
    opacity: 1;
  }
  .row.off .t {
    color: #9ca3af;
  }
  .row.hot {
    background: #fff0f6;
    border-color: #f5c2d6;
  }
  .row.at {
    outline: 2px solid #2b3a8c;
  }
  .row.ran {
    background: #e8f8ee;
    border-color: #9fdcb5;
  }
  .k {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  kbd {
    font: 11.5px ui-monospace, monospace;
    background: #fff;
    border: 1px solid #d5d7de;
    border-bottom-width: 2px;
    border-radius: 5px;
    padding: 1px 6px;
    color: #111827;
  }
  .k i {
    font-size: 11px;
    color: #9ca3af;
    font-style: normal;
  }
  em {
    font-size: 11.5px;
    color: #6b7280;
  }
  .done {
    font-size: 11px;
    color: #15803d;
  }
  .empty {
    color: #6b7280;
    padding: 12px;
  }
  footer {
    font-size: 11px;
    color: #6b7280;
    padding: 6px 12px;
    border-top: 1px solid #e6e7ec;
    background: #fff;
  }
</style>
