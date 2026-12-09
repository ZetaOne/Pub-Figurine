<script lang="ts">
  import { onMount } from 'svelte';
  import { deleteSnapshot, listSnapshots, saveSnapshot, snapshotProject, type Snapshot } from '../lib/project';
  import { editor } from '../lib/store.svelte';
  import { makeThumbnail } from '../lib/thumbs';

  let { onclose }: { onclose: () => void } = $props();
  let list = $state<Snapshot[]>([]);
  let name = $state('');
  let busy = $state(false);
  const pid = editor.project.id!;

  onMount(async () => {
    list = await listSnapshots(pid).catch(() => []);
    name = `Version ${list.length + 1}`;
  });

  async function save() {
    busy = true;
    try {
      const snap = $state.snapshot(editor.project) as typeof editor.project;
      const thumb = await makeThumbnail(snap).catch(() => undefined);
      await saveSnapshot(snap, name.trim() || `Version ${list.length + 1}`, thumb);
      list = await listSnapshots(pid);
      name = `Version ${list.length + 1}`;
      editor.flash('Snapshot saved in this browser');
    } catch (e) {
      alert((e as Error).message);
    } finally {
      busy = false;
    }
  }

  async function restore(s: Snapshot) {
    busy = true;
    try {
      const p = await snapshotProject(s);
      editor.project.pages = p.pages;
      editor.project.style = p.style;
      editor.project.assets = { ...editor.project.assets, ...p.assets };
      editor.pageIndex = 0;
      editor.selection = [];
      editor.assetVersion++;
      editor.commit();
      editor.flash(`Restored “${s.name}” — Ctrl+Z goes back`);
      onclose();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      busy = false;
    }
  }

  async function remove(s: Snapshot) {
    if (!confirm(`Delete snapshot “${s.name}”?`)) return;
    await deleteSnapshot(pid, s.id);
    list = await listSnapshots(pid);
  }

  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Snapshots">
    <h2>Snapshots</h2>
    <p class="hint">Named versions of this figure, kept in this browser (e.g. “Submitted”, “Revision 1”). Restoring is one undo step.</p>
    <div class="new">
      <input bind:value={name} placeholder="Name" onkeydown={(e) => e.key === 'Enter' && save()} />
      <button class="primary" onclick={save} disabled={busy}>Save snapshot</button>
    </div>
    <div class="list">
      {#each list as s (s.id)}
        <div class="row">
          {#if s.thumb}<img src={s.thumb} alt="" />{:else}<div class="ph"></div>{/if}
          <div class="info"><b>{s.name}</b><span>{when(s.time)} · {s.pages} page{s.pages === 1 ? '' : 's'}</span></div>
          <button onclick={() => restore(s)} disabled={busy}>Restore</button>
          <button class="del" onclick={() => remove(s)} disabled={busy} aria-label="Delete">✕</button>
        </div>
      {:else}
        <p class="empty">No snapshots yet.</p>
      {/each}
    </div>
    <div class="actions"><button onclick={onclose}>Close</button></div>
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
    width: min(560px, 92vw);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  h2 {
    margin: 0;
    font-size: 17px;
  }
  .hint {
    font-size: 12px;
    color: var(--muted);
    margin: 6px 0 12px;
  }
  .new {
    display: flex;
    gap: 8px;
  }
  .new input {
    flex: 1;
  }
  .list {
    margin-top: 12px;
    max-height: 50vh;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 6px 8px;
  }
  .row img,
  .ph {
    width: 64px;
    height: 42px;
    object-fit: contain;
    background: #f3f2f8;
    border-radius: 4px;
  }
  .info {
    flex: 1;
    display: flex;
    flex-direction: column;
    font-size: 13px;
    min-width: 0;
  }
  .info span {
    font-size: 11.5px;
    color: var(--muted);
  }
  .del {
    padding: 4px 8px;
  }
  .empty {
    color: var(--muted);
    font-size: 13px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 14px;
  }
</style>
