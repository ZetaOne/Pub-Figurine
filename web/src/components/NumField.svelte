<script lang="ts">
  import { editor } from '../lib/store.svelte';

  let {
    value = $bindable(),
    label = '',
    unit = '',
    step = 0.1,
    min = undefined,
    max = undefined,
    digits = 2,
    title = '',
    onset = undefined,
  }: {
    value: number;
    label?: string;
    unit?: string;
    step?: number;
    min?: number;
    max?: number;
    digits?: number;
    title?: string;
    onset?: (v: number) => void;
  } = $props();

  const fmt = (v: number) => (Number.isFinite(v) ? String(+v.toFixed(digits)) : '');

  function input(e: Event) {
    let v = parseFloat((e.currentTarget as HTMLInputElement).value);
    if (Number.isNaN(v)) return;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    if (onset) onset(v);
    else value = v;
  }
</script>

<label class="num" {title}>
  {#if label}<span class="lbl">{label}</span>{/if}
  <input type="number" value={fmt(value)} {step} {min} {max} oninput={input} onchange={() => editor.commit()} />
  {#if unit}<span class="unit">{unit}</span>{/if}
</label>

<style>
  .num {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .lbl {
    flex: none;
    white-space: nowrap;
    color: var(--muted);
    font-size: 11px;
  }
  input {
    flex: 1;
    width: 100%;
    min-width: 40px;
  }
  .unit {
    flex: none;
    color: var(--muted);
    font-size: 11px;
  }
</style>
