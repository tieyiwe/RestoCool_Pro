/**
 * One live connection per page. Several parts of a screen listen to the same stream (board, floor
 * plan, join prompt, bell…); each used to open its own EventSource, and browsers allow only about 6
 * connections per site over HTTP/1.1: with the streams always open, the page's other requests
 * would wait behind them. `openStream()` hands out a light handle on one shared EventSource per
 * URL (closed when the last handle closes). Same API as EventSource for what the screens use.
 */
type Fn = (ev: MessageEvent) => void;

class Shared {
  es!: EventSource;
  handles = new Set<StreamHandle>();
  ready = false;
  failed = false;
  private types = new Set<string>(["ready"]);
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(readonly url: string) {
    this.open();
  }
  /** (Re)opens the real EventSource and attaches every event type the screens listen to. */
  private open() {
    const es = new EventSource(this.url);
    this.es = es;
    es.addEventListener("ready", () => {
      this.ready = true;
      this.failed = false;
      this.retry = 0;
    });
    es.addEventListener("error", () => {
      if (this.es !== es) return;
      this.ready = false;
      this.failed = true;
      for (const h of [...this.handles]) h.onerror?.(new Event("error"));
      // The browser gives up for good after a refused answer (401, 429, 503 during a publish…):
      // reopen it ourselves, slower and slower (5 s → 5 min), instead of polling forever.
      if (es.readyState === EventSource.CLOSED) this.reconnectLater();
    });
    for (const type of this.types) this.forward(es, type);
  }
  private reconnectLater() {
    if (this.timer || this.handles.size === 0) return;
    const delay = Math.min(5 * 60_000, 5_000 * 2 ** this.retry++);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.handles.size === 0) return;
      // Hidden screen: wait until it is shown again (no reconnect loop for a phone in a pocket).
      if (document.visibilityState !== "visible") {
        const again = () => {
          if (document.visibilityState !== "visible") return;
          document.removeEventListener("visibilitychange", again);
          if (this.handles.size > 0 && this.es.readyState === EventSource.CLOSED) this.open();
        };
        document.addEventListener("visibilitychange", again);
        return;
      }
      this.open();
    }, delay);
  }
  private forward(es: EventSource, type: string) {
    es.addEventListener(type, (ev) => {
      if (this.es !== es) return;
      for (const h of [...this.handles]) h.dispatch(type, ev as MessageEvent);
    });
  }
  /** Forward one event type to every handle (attached once on the real stream). */
  listen(type: string) {
    if (this.types.has(type)) return;
    this.types.add(type);
    this.forward(this.es, type);
  }
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.es.close();
  }
}

const streams = new Map<string, Shared>();

export class StreamHandle {
  onerror: ((ev: Event) => void) | null = null;
  private fns = new Map<string, Set<Fn>>();
  private closed = false;
  constructor(private readonly shared: Shared) {
    shared.handles.add(this);
    // A screen that joins an already open stream still hears « ready » (or the failure).
    queueMicrotask(() => {
      if (this.closed) return;
      if (shared.ready) this.dispatch("ready", new MessageEvent("ready", { data: "{}" }));
      else if (shared.failed) this.onerror?.(new Event("error"));
    });
  }
  addEventListener(type: string, fn: Fn) {
    this.shared.listen(type);
    let set = this.fns.get(type);
    if (!set) this.fns.set(type, (set = new Set()));
    set.add(fn);
  }
  removeEventListener(type: string, fn: Fn) {
    this.fns.get(type)?.delete(fn);
  }
  dispatch(type: string, ev: MessageEvent) {
    if (this.closed) return;
    for (const fn of [...(this.fns.get(type) ?? [])]) fn(ev);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.shared.handles.delete(this);
    if (this.shared.handles.size === 0) {
      this.shared.stop();
      if (streams.get(this.shared.url) === this.shared) streams.delete(this.shared.url);
    }
  }
}

export function openStream(url: string): StreamHandle {
  let s = streams.get(url);
  if (!s) {
    s = new Shared(url);
    streams.set(url, s);
  }
  return new StreamHandle(s);
}
