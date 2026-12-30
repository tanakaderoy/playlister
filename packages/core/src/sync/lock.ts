/** Releases the lock. Resolves once someone else can take it. */
export type ReleaseLock = () => Promise<void>;

export interface JobLock {
  /** Never waits: resolves to null while the lock is held elsewhere. */
  tryAcquire(name: string): Promise<ReleaseLock | null>;
}

/** The part of the Web Locks API's `navigator.locks` that is used. */
export interface LockManagerLike {
  request(
    name: string,
    options: { ifAvailable: true },
    callback: (lock: unknown) => Promise<void> | undefined,
  ): Promise<unknown>;
}

/** For a single process: the native app, and tests. */
export function createMemoryLock(): JobLock {
  const held = new Set<string>();
  return {
    async tryAcquire(name) {
      if (held.has(name)) return null;
      held.add(name);
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        held.delete(name);
      };
    },
  };
}

/** Shared by all tabs of one origin. The browser frees the lock of a tab that goes away. */
export function createWebLock(locks: LockManagerLike): JobLock {
  return {
    tryAcquire(name) {
      return new Promise((resolve, reject) => {
        let unlock = () => {};
        const held = new Promise<void>((done) => {
          unlock = done;
        });
        const request: Promise<unknown> = locks.request(name, { ifAvailable: true }, (lock) => {
          if (!lock) {
            resolve(null);
            return undefined;
          }
          resolve(async () => {
            unlock();
            await request;
          });
          return held;
        });
        request.catch(reject);
      });
    },
  };
}
