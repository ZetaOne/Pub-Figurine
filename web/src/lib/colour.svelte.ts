// Colour management settings: which CMYK output profile (ICC) is used for CMYK
// TIFF and PDF/X-4 export, and the rendering intent. Bundled profiles are the
// CC0 colord set (see public/icc/README.txt); users may load their own printer
// or journal profile, which is remembered in this browser.

import { runExport } from './engine';

export interface ProfileChoice {
  id: string;
  label: string;
  /** OutputConditionIdentifier for PDF/X */
  condition: string;
}

export const BUNDLED: ProfileChoice[] = [
  { id: 'FOGRA39L_coated', label: 'FOGRA39 — coated paper, Europe (ISO 12647-2)', condition: 'FOGRA39' },
  { id: 'GRACoL_TR006_coated', label: 'GRACoL coated (CGATS TR 006) — US sheet-fed', condition: 'CGATS TR 006' },
  { id: 'SWOP_TR005_coated_5', label: 'SWOP coated #5 (CGATS TR 005) — US web', condition: 'CGATS TR 005' },
  { id: 'FOGRA29L_uncoated', label: 'FOGRA29 — uncoated paper, Europe', condition: 'FOGRA29' },
];

export type Intent = 'relative' | 'perceptual' | 'saturation' | 'absolute';

const KEY = 'pubfig.colour';
const CUSTOM_KEY = 'pubfig.colour.icc';

function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

class ColourSettings {
  profile = $state<string>('FOGRA39L_coated');
  intent = $state<Intent>('relative');
  customName = $state<string>('');
  /** Description read from the loaded profile, '' until loaded. */
  description = $state<string>('');
  error = $state<string>('');
  private custom: Uint8Array | null = null;
  private applied = '';

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      if (typeof s.profile === 'string') this.profile = s.profile;
      if (typeof s.intent === 'string') this.intent = s.intent;
      if (typeof s.customName === 'string') this.customName = s.customName;
      const c = localStorage.getItem(CUSTOM_KEY);
      if (c) this.custom = fromB64(c);
    } catch {
      /* ignore broken settings */
    }
    if (this.profile === 'custom' && !this.custom) this.profile = 'FOGRA39L_coated';
  }

  get hasCustom() {
    return this.custom !== null;
  }

  /** OutputConditionIdentifier for PDF/X-4. */
  get condition(): string {
    if (this.profile === 'custom') return this.description || this.customName || 'Custom';
    return BUNDLED.find((b) => b.id === this.profile)?.condition ?? 'Custom';
  }

  private save() {
    localStorage.setItem(KEY, JSON.stringify({ profile: this.profile, intent: this.intent, customName: this.customName }));
  }

  async loadCustom(file: File): Promise<void> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Validate in the engine first.
    const desc = await runExport<string>({ op: 'cmyk', icc: bytes.slice(), intent: this.intent });
    this.custom = bytes;
    this.customName = file.name;
    this.profile = 'custom';
    this.description = desc;
    this.applied = '';
    try {
      localStorage.setItem(CUSTOM_KEY, toB64(bytes));
    } catch {
      this.error = 'Profile is too large to remember in this browser; it will be used for this session only.';
    }
    this.save();
  }

  set(profile: string, intent: Intent) {
    this.profile = profile;
    this.intent = intent;
    this.save();
  }

  private async bytes(): Promise<Uint8Array> {
    if (this.profile === 'custom' && this.custom) return this.custom.slice();
    const res = await fetch(`${import.meta.env.BASE_URL}icc/${this.profile}.icc`);
    if (!res.ok) throw new Error(`could not load colour profile ${this.profile}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Make sure the export worker holds the selected profile and intent. */
  async apply(): Promise<void> {
    const key = `${this.profile}|${this.intent}|${this.customName}`;
    if (key === this.applied) return;
    this.error = '';
    try {
      this.description = await runExport<string>({ op: 'cmyk', icc: await this.bytes(), intent: this.intent });
      this.applied = key;
    } catch (e) {
      this.error = (e as Error).message;
      throw e;
    }
  }
}

export const colour = new ColourSettings();
