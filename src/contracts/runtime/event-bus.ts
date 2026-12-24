type Handler<T> = (payload: T) => void;

export class EventBus<Events extends object> {
  private readonly handlers = new Map<keyof Events, Set<Handler<never>>>();

  on<K extends keyof Events>(
    type: K,
    handler: Handler<Events[K]>
  ): () => void {
    const set = this.handlers.get(type) ?? new Set<Handler<never>>();
    set.add(handler);
    this.handlers.set(type, set);
    return () => {
      set.delete(handler);
    };
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    for (const handler of [...(this.handlers.get(type) ?? [])]) {
      (handler as Handler<Events[K]>)(payload);
    }
  }
}
