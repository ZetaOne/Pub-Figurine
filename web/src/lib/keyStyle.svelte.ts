// Which key names to show (⌘ ⌥ ⇧ on a Mac, Ctrl / Alt / Shift elsewhere):
// detected from the system, with a remembered override.
import { detectMac } from './shortcuts';

const KEY = 'pubfig.keyStyle';
const saved = (() => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
})();
export const keyStyle = $state({ mac: saved ? saved === 'mac' : detectMac(), detected: detectMac() });
export function setMacKeys(mac: boolean) {
  keyStyle.mac = mac;
  try {
    // Back to automatic when it matches the system again.
    if (mac === keyStyle.detected) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mac ? 'mac' : 'pc');
  } catch {
    /* private mode */
  }
}
