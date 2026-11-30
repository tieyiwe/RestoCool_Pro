/**
 * One live connection per page. Several parts of a screen listen to the same stream (board, floor
 * plan, join prompt, bell…); each used to open its own EventSource, and browsers allow only about 6
 * connections per site over HTTP/1.1: with the streams always open, the page's other requests
 * would wait behind them. `openStream()` hands out a light handle on one shared EventSource per
 * URL (closed when the last handle closes). Same API as EventSource for what the screens use.
 */
type Fn = (ev: MessageEvent) => void;

class Shared {
  es: EventSource;
  handles = new Set<StreamHandle>();
  ready = false;
  failed = false;
  private types = new Set<string>();
  constructor(readonly url: string) {
    this.es = new EventSource(url);
    this.es.addEventListener("ready", () => {
      this.ready = true;
      this.failed = false;
    });
    this.es.addEventListener("error", () => {
      this.ready = false;
      this.failed = true;
      for (const h of [...this.handles]) h.onerror?.(new Event("error"));
    });
    this.listen("ready");
  }
  /** Forward one event type to every handle (attached once on the real stream). */
  listen(type: string) {
    if (this.types.has(type)) return;
    this.types.add(type);
    this.es.addEventListener(type, (ev) => {
      for (const h of [...this.handles]) h.dispatch(type, ev as MessageEvent);
    });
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
      this.shared.es.close();
      if (streams.get(this.shared.url) === this.shared) streams.delete(this.shared.url);
    }
  }
}

export function openStream(url: string): StreamHandle {
  let s = streams.get(url);
  if (!s || s.es.readyState === EventSource.CLOSED) {
    s = new Shared(url);
    streams.set(url, s);
  }
  return new StreamHandle(s);
}
