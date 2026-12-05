/**
 * Keep the page link in step with the inputs (v2, G7). Started once the first state is loaded: until the
 * user changes something the link stays clean; afterwards every change rewrites the hash (debounced, no
 * history entries, so Back still leaves the page). Pasting another link into the address bar loads it.
 */
import { useStore } from './store';
import { decodeState, encodeState } from './urlState';

let timer: ReturnType<typeof setTimeout> | null = null;
let written = '';

function write() {
  timer = null;
  const { state } = useStore.getState();
  if (state.plot.length < 3) return;
  const hash = `#${encodeState(state)}`;
  if (hash === location.hash) return;
  written = hash;
  history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`);
}

export function startUrlSync(): void {
  if (typeof window === 'undefined') return;
  const baseline = useStore.getState().state;
  useStore.subscribe((s, prev) => {
    if (s.state === prev.state) return;
    if (s.state === baseline && !location.hash) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, s.dragging ? 600 : 250);
  });
  window.addEventListener('hashchange', () => {
    if (location.hash === written) return;
    const next = decodeState(location.hash);
    if (next) useStore.getState().loadState(next);
  });
}

/** The link to the current inputs, written now (for the copy button). */
export function currentLink(): string {
  const { state } = useStore.getState();
  if (state.plot.length < 3) return location.href;
  const hash = `#${encodeState(state)}`;
  return `${location.origin}${location.pathname}${location.search}${hash}`;
}
