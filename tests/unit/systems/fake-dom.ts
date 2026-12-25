/** 輕量 Node DOM 替身，供無 jsdom 的單元測試驗證事件、樣式與節點清理。 */
export type FakeEvent = {
  type: string;
  target: FakeElement | null;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [key: string]: unknown;
};

type Listener = (event: FakeEvent) => void;

export class FakeEventTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, fn: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(fn);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  listenerCount(type?: string): number {
    if (type) return this.listeners.get(type)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  dispatch(type: string, props: Record<string, unknown> = {}): FakeEvent {
    const event: FakeEvent = {
      type,
      target: this instanceof FakeElement ? this : null,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
      ...props
    };
    this.invokeListeners(event);
    return event;
  }

  protected invokeListeners(event: FakeEvent): void {
    for (const fn of [...(this.listeners.get(event.type) ?? [])]) {
      fn(event);
    }
  }
}

export class FakeElement extends FakeEventTarget {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly children: FakeElement[] = [];
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  parentNode: FakeElement | null = null;
  textContent = '';
  type = '';
  disabled = false;
  rect = { left: 0, top: 0, width: 400, height: 800 };
  pointerLockRequests = 0;
  private readonly capturedPointers = new Set<number>();

  constructor(tagName: string, doc: FakeDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  contains(other: unknown): boolean {
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.rect;
  }

  requestPointerLock(): void {
    this.pointerLockRequests += 1;
  }

  setPointerCapture(id: number): void {
    this.capturedPointers.add(id);
  }

  hasPointerCapture(id: number): boolean {
    return this.capturedPointers.has(id);
  }

  releasePointerCapture(id: number): void {
    this.capturedPointers.delete(id);
  }

  find(predicate: (el: FakeElement) => boolean): FakeElement | null {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const found = child.find(predicate);
      if (found) return found;
    }
    return null;
  }

  override dispatch(type: string, props: Record<string, unknown> = {}): FakeEvent {
    const event = super.dispatch(type, props);
    let current = this.parentNode;
    while (current && !event.propagationStopped) {
      current.invokeListeners(event);
      current = current.parentNode;
    }
    return event;
  }
}

export class FakeWindow extends FakeEventTarget {
  reducedMotion = false;
  matchMedia(): { matches: boolean } {
    return { matches: this.reducedMotion };
  }
}

export class FakeDocument extends FakeEventTarget {
  readonly defaultView = new FakeWindow();
  readonly body: FakeElement;
  pointerLockElement: FakeElement | null = null;
  visibilityState: 'visible' | 'hidden' = 'visible';

  constructor() {
    super();
    this.body = new FakeElement('body', this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}
