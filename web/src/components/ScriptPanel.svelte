<script lang="ts">
  import { PYODIDE_VERSION } from '../lib/pyVersion';
  import { runPython, SNIPPETS, stopPython, warmPython } from '../lib/python';

  let { onclose }: { onclose: () => void } = $props();

  const saved = localStorage.getItem('pubfig.script');
  let code = $state(saved ?? SNIPPETS[0].code);
  let log = $state<{ kind: string; text: string }[]>([]);
  let status = $state('');
  let running = $state(false);
  let files = $state(new Map<string, Uint8Array>());
  let fileInput = $state<HTMLInputElement>();
  let logEl = $state<HTMLPreElement>();

  function append(kind: string, text: string) {
    log = [...log.slice(-400), { kind, text }];
    queueMicrotask(() => logEl && (logEl.scrollTop = logEl.scrollHeight));
  }

  $effect(() => {
    warmPython((m) => {
      if (m.type === 'status') status = m.text;
      else if (m.type === 'error') append('err', m.text);
    });
  });

  async function run() {
    localStorage.setItem('pubfig.script', code);
    running = true;
    append('cmd', '▶ Run');
    await runPython(code, files, (m) => {
      if (m.type === 'status') status = m.text;
      else if (m.type === 'stdout') append('out', m.text);
      else if (m.type === 'stderr' || m.type === 'error') append('err', m.text);
    });
    running = false;
  }

  function stop() {
    stopPython();
    running = false;
    status = 'Stopped — Python will restart on the next run.';
  }

  async function addFiles(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const next = new Map(files);
    for (const f of input.files ?? []) next.set(f.name.replace(/[^\w.\-]+/g, '_'), new Uint8Array(await f.arrayBuffer()));
    files = next;
    input.value = '';
  }

  function onKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!running) run();
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const t = e.currentTarget as HTMLTextAreaElement;
      const s = t.selectionStart;
      code = code.slice(0, s) + '    ' + code.slice(t.selectionEnd);
      queueMicrotask(() => t.setSelectionRange(s + 4, s + 4));
    }
  }
</script>

<aside class="panel" aria-label="Python scripting">
  <header>
    <h2>Python</h2>
    <select
      value=""
      onchange={(e) => {
        const s = SNIPPETS.find((x) => x.name === e.currentTarget.value);
        if (s) code = s.code;
        e.currentTarget.value = '';
      }}
      aria-label="Example scripts"
    >
      <option value="" disabled>Examples…</option>
      {#each SNIPPETS as s (s.name)}<option value={s.name}>{s.name}</option>{/each}
    </select>
    <button class="close" onclick={onclose} aria-label="Close">✕</button>
  </header>
  <textarea class="code" bind:value={code} onkeydown={onKey} spellcheck="false" aria-label="Python code"></textarea>
  <div class="bar">
    <button class="primary" onclick={run} disabled={running}>{running ? 'Running…' : 'Run (Ctrl+Enter)'}</button>
    {#if running}<button onclick={stop}>Stop</button>{/if}
    <button onclick={() => fileInput?.click()} title="CSV, TXT, NPY, TIFF… available as pubfig.files">Data files…</button>
    <input bind:this={fileInput} type="file" multiple hidden onchange={addFiles} />
    <button onclick={() => (log = [])}>Clear</button>
  </div>
  {#if files.size}
    <div class="files">
      {#each [...files.keys()] as f (f)}
        <span class="chip">{f}<button aria-label="Remove {f}" onclick={() => { const n = new Map(files); n.delete(f); files = n; }}>×</button></span>
      {/each}
    </div>
  {/if}
  <p class="status">{status}</p>
  <pre class="log" bind:this={logEl}>{#each log as l, i (i)}<span class={l.kind}>{l.text}
</span>{/each}</pre>
  <p class="foot">
    Pyodide {PYODIDE_VERSION} (CPython in WebAssembly) with numpy, scipy, scikit-image, pandas, matplotlib, OpenCV… loaded from the
    jsDelivr CDN on first use. Your images and data stay in this browser.
  </p>
</aside>

<style>
  .panel {
    position: fixed;
    right: 12px;
    bottom: 12px;
    width: min(520px, 94vw);
    height: min(640px, 80vh);
    background: var(--panel);
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 10px;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.25);
    display: flex;
    flex-direction: column;
    padding: 10px 12px;
    gap: 6px;
    z-index: 40;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h2 {
    margin: 0;
    font-size: 15px;
  }
  header select {
    flex: 1;
  }
  .close {
    border: none;
    background: none;
  }
  .code {
    flex: 1.4;
    font-family: 'Cousine', ui-monospace, monospace;
    font-size: 12px;
    line-height: 1.4;
    resize: none;
    tab-size: 4;
    white-space: pre;
    padding: 6px;
  }
  .bar {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .files {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .chip {
    font-size: 11px;
    background: #eef2ff;
    border-radius: 10px;
    padding: 1px 4px 1px 8px;
  }
  .chip button {
    border: none;
    background: none;
    padding: 0 3px;
  }
  .status {
    font-size: 11px;
    color: var(--muted);
    margin: 0;
    min-height: 14px;
  }
  .log {
    flex: 1;
    overflow: auto;
    background: #0f172a;
    color: #e2e8f0;
    font-size: 11px;
    padding: 6px;
    margin: 0;
    border-radius: 6px;
    white-space: pre-wrap;
  }
  .log .err {
    color: #fca5a5;
  }
  .log .cmd {
    color: #93c5fd;
  }
  .foot {
    font-size: 10px;
    color: var(--muted);
    margin: 0;
  }
</style>
