import { ProviderError } from '../errors';
import type { ProviderId } from '../model';
import { createJobsRepo, readJson, TERMINAL_PHASES } from '../storage/repos';
import { cancelJob, confirmReview, pauseJob, resumeJob, runJob } from './engine';
import { isRunnable } from './job';
import type { JobLock, ReleaseLock } from './lock';
import type { ReviewDecision } from './review';
import type { EngineDeps, EngineEvent, SyncJob } from './types';

/** How long a network-paused job waits for its first retry (D14). Doubles with every failure. */
const RETRY_BASE_MS = 15_000;
const RETRY_MAX_MS = 15 * 60_000;

/** `user`: never resumed by itself. `auto`: paused because the app went to the background. */
type Hold = 'user' | 'auto';
/** Consecutive runs that ended offline, and how far the job had got by then. */
interface Retry {
  count: number;
  progress: number;
}
/** Why the runner, not the user, wants to run a job. */
type Trigger = 'start' | 'tick' | 'wake' | 'online';

const holdKey = (id: string) => `runner:hold:${id}`;
const retryKey = (id: string) => `runner:retry:${id}`;

export interface RunnerDeps {
  engine: EngineDeps;
  lock: JobLock;
  serviceName(provider: ProviderId): string;
  /** Called with every state of a job that the runner reads or writes. */
  onJob(job: SyncJob): void;
  onRunning?(jobId: string, running: boolean): void;
  /** Failures of these are ignored. */
  keepAwake?: { activate(tag: string): unknown; deactivate(tag: string): unknown };
  /** Failures of work that nobody is waiting for. */
  onError?(error: unknown): void;
}

interface Run {
  controller: AbortController;
  /** The job needs no further steps; the run is only cleaning up. */
  ended: boolean;
  done: Promise<void>;
}

/** A run that was started. In an object, so that awaiting it does not wait for the run. */
interface Launched {
  run: Run;
  /** The job as it was stored before this run. */
  job: SyncJob;
}

/** The right to change one job, held for the length of one operation. */
interface Claim {
  /** Takes the target provider's only run slot. False when another job has it. */
  take(): boolean;
  /** Runs the job. Only after `take()` answered true. */
  launch(next: SyncJob, previous: SyncJob): Launched;
}

const isNetworkPause = (job: SyncJob) =>
  job.phase === 'paused' && (job.error?.code === 'network' || job.error?.code === 'timeout');

/** Grows when a run gets somewhere. Reading the same things again after a failure does not. */
const progressOf = (job: SyncJob) =>
  job.sourceTracks.length + Object.keys(job.matches).length + job.stats.added + job.stats.removed;

const retryDelay = (retry: Retry | null) =>
  Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, (retry?.count ?? 1) - 1));

/**
 * Runs sync jobs: at most one per target provider, also across everything that shares `lock`, and
 * never one job twice. A job is only changed while its target's lock is held, and is read from
 * storage again once the lock has been taken.
 */
export function createRunner(deps: RunnerDeps) {
  const { store, now } = deps.engine;
  const jobs = createJobsRepo(store);
  const listeners = new Set<(event: EngineEvent) => void>();
  const engine: EngineDeps = {
    ...deps.engine,
    onEvent: (event) => {
      deps.engine.onEvent?.(event);
      for (const listener of listeners) listener(event);
    },
  };

  const runs = new Map<string, Run>();
  /** The job that may run for each target provider. */
  const slots = new Map<ProviderId, string>();
  const locks = new Map<ProviderId, { count: number; acquired: Promise<ReleaseLock | null> }>();
  const releasing = new Map<ProviderId, Promise<void>>();
  const queues = new Map<string, Promise<unknown>>();
  /** Counts pause and cancel calls, which supersede the starts and resumes made before them. */
  const stops = new Map<string, number>();
  const cancels = new Map<string, Promise<Launched | undefined>>();
  /** Jobs the runner wants to run but could not, because their target was busy. */
  const deferred = new Set<string>();
  const backgrounded = new Set<string>();
  let suspended = false;

  const report = (error: unknown) => deps.onError?.(error);
  const stopCount = (id: string) => stops.get(id) ?? 0;

  /** Runs operations on one job one after another. */
  function serialize<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const result = (queues.get(id) ?? Promise.resolve()).then(operation);
    const tail: Promise<void> = result
      .then(
        () => {},
        () => {},
      )
      .then(() => {
        if (queues.get(id) === tail) queues.delete(id);
      });
    queues.set(id, tail);
    return result;
  }

  /** Waits for a run that is stopping. True when the job is running and going to go on. */
  async function stillRunning(id: string): Promise<boolean> {
    const run = runs.get(id);
    if (!run) return false;
    if (!run.controller.signal.aborted && !run.ended) return true;
    await run.done.catch(() => {});
    return false;
  }

  /** Takes the target's lock, which this runner's own operations share. */
  async function holdLock(provider: ProviderId): Promise<ReleaseLock | null> {
    let entry = locks.get(provider);
    if (!entry) {
      const free = releasing.get(provider) ?? Promise.resolve();
      entry = {
        count: 0,
        acquired: free.then(() => deps.lock.tryAcquire(`playlister:sync:${provider}`)),
      };
      locks.set(provider, entry);
    }
    const held = entry;
    const forget = () => {
      if (locks.get(provider) === held) locks.delete(provider);
    };
    held.count += 1;
    let release: ReleaseLock | null;
    try {
      release = await held.acquired;
    } catch (error) {
      forget();
      throw error;
    }
    if (!release) {
      forget();
      return null;
    }
    const unlock = release;
    let done = false;
    return async () => {
      if (done) return;
      done = true;
      held.count -= 1;
      if (held.count > 0) return;
      forget();
      const released = unlock().catch(report);
      releasing.set(provider, released);
      await released;
    };
  }

  const busy = (provider: ProviderId) =>
    new ProviderError({
      code: 'invalid_input',
      provider,
      message: `Another transfer to ${deps.serviceName(provider)} is running. Wait for it to finish.`,
    });

  /**
   * Calls `change` with the stored job while holding its target's lock. Answers `busy` without
   * calling it when the lock is held elsewhere.
   */
  async function locked<T>(
    id: string,
    change: (job: SyncJob, claim: Claim) => Promise<T>,
  ): Promise<{ value?: T; busy?: ProviderId }> {
    const found = await jobs.get(id);
    if (!found) return {};
    const { provider } = found.target;
    const release = await holdLock(provider);
    if (!release) return { busy: provider };
    let claimed = false;
    let launched = false;
    try {
      const job = await jobs.get(id);
      if (!job) return {};
      deps.onJob(job);
      const claim: Claim = {
        take() {
          if (slots.has(provider)) return false;
          slots.set(provider, id);
          claimed = true;
          return true;
        },
        launch(next, previous) {
          if (!claimed) throw new Error('launch without the run slot');
          launched = true;
          return { run: launch(next, release), job: previous };
        },
      };
      return { value: await change(job, claim) };
    } finally {
      if (!launched) {
        if (claimed) slots.delete(provider);
        await release();
      }
    }
  }

  /** The run keeps the slot and the lock until it settles. */
  function launch(job: SyncJob, release: ReleaseLock): Run {
    const { id } = job;
    const run: Run = {
      controller: new AbortController(),
      ended: false,
      done: Promise.resolve(),
    };
    const { signal } = run.controller;
    runs.set(id, run);
    deps.onRunning?.(id, true);
    const tag = `sync-${id}`;
    const awake = (async () => {
      await deps.keepAwake?.activate(tag);
    })().catch(() => {});
    run.done = (async () => {
      try {
        if (suspended) {
          // Started while the app is in the background: store it as paused, to resume later.
          backgrounded.add(id);
          const held = store.set(holdKey(id), 'auto' satisfies Hold);
          run.controller.abort();
          await held;
        }
        const last = await runJob(job, engine, {
          signal,
          onProgress: (next) => {
            if (!isRunnable(next)) run.ended = true;
            deps.onJob(next);
          },
        });
        await record(last);
      } finally {
        const released = release();
        runs.delete(id);
        slots.delete(job.target.provider);
        void awake.then(() => deps.keepAwake?.deactivate(tag)).catch(() => {});
        deps.onRunning?.(id, false);
        await released;
      }
    })();
    run.done.catch(report);
    return run;
  }

  async function readRetry(id: string): Promise<Retry | null> {
    return (await readJson(store, retryKey(id))) as Retry | null;
  }

  async function forget(id: string): Promise<void> {
    await store.remove(holdKey(id));
    await store.remove(retryKey(id));
  }

  /** What has to be remembered about how a run ended. */
  async function record(job: SyncJob): Promise<void> {
    if (TERMINAL_PHASES.has(job.phase)) return forget(job.id);
    if (!isNetworkPause(job)) return;
    const last = await readRetry(job.id);
    const progress = progressOf(job);
    const count = !last || progress > last.progress ? 1 : last.count + 1;
    const best = Math.max(progress, last?.progress ?? 0);
    await store.set(retryKey(job.id), JSON.stringify({ count, progress: best }));
  }

  /** `start` and `resume`, called by the user. */
  async function request(id: string, unstop: boolean): Promise<void> {
    const stop = stopCount(id);
    const launched = await serialize(id, async () => {
      if (await stillRunning(id)) return undefined;
      const result = await locked(id, async (job, claim) => {
        if (stop !== stopCount(id) || !(unstop || isRunnable(job))) return undefined;
        const next = resumeJob(job, now(), { afterRestart: true });
        if (!isRunnable(next)) return undefined;
        if (!claim.take()) throw busy(job.target.provider);
        await store.remove(holdKey(id));
        if (unstop) await store.remove(retryKey(id));
        await jobs.save(next);
        deps.onJob(next);
        // A pause that arrived meanwhile is queued behind this and stores the job as paused.
        return stop === stopCount(id) ? claim.launch(next, job) : undefined;
      });
      if (result.busy) throw busy(result.busy);
      deferred.delete(id);
      return result.value;
    });
    await launched?.run.done;
  }

  /** Whether the runner may resume this job by itself. */
  async function isDue(job: SyncJob, hold: string | null, trigger: Trigger): Promise<boolean> {
    if (isRunnable(job)) return trigger === 'start' || hold === 'auto' || deferred.has(job.id);
    if (job.phase !== 'paused' && job.phase !== 'waiting_quota') return false;
    if (job.resumeAt !== undefined) return job.resumeAt <= now();
    if (hold === 'auto') return true;
    if (!isNetworkPause(job)) return false;
    if (trigger === 'start' || trigger === 'online') return true;
    return now() - job.updatedAt >= retryDelay(await readRetry(job.id));
  }

  /** A resume that nobody asked for. Does nothing to a job that the user paused. */
  async function auto(id: string, trigger: Trigger): Promise<Launched | undefined> {
    const stop = stopCount(id);
    return serialize(id, async () => {
      if (suspended || (await stillRunning(id))) return undefined;
      const result = await locked(id, async (job, claim) => {
        const hold = await store.get(holdKey(id));
        if (hold === ('user' satisfies Hold)) {
          // The app closed before the pause was stored.
          if (isRunnable(job)) await save(pauseJob(job, now()));
          deferred.delete(id);
          return undefined;
        }
        if (!(await isDue(job, hold, trigger))) {
          deferred.delete(id);
          return undefined;
        }
        if (!claim.take()) {
          deferred.add(id);
          return undefined;
        }
        const next = resumeJob(job, now(), { afterRestart: true });
        if (!isRunnable(next) || stop !== stopCount(id)) return undefined;
        deferred.delete(id);
        await store.remove(holdKey(id));
        await save(next);
        return stop === stopCount(id) ? claim.launch(next, job) : undefined;
      });
      if (result.busy) deferred.add(id);
      return result.value;
    });
  }

  async function save(job: SyncJob): Promise<void> {
    await jobs.save(job);
    deps.onJob(job);
  }

  /** Stops the run at once, and supersedes starts and resumes that have not launched yet. */
  function interrupt(id: string): void {
    stops.set(id, stopCount(id) + 1);
    deferred.delete(id);
    backgrounded.delete(id);
    runs.get(id)?.controller.abort();
  }

  async function stopRun(id: string): Promise<void> {
    runs.get(id)?.controller.abort();
    await stillRunning(id);
  }

  function pause(id: string): void {
    interrupt(id);
    const held = store.set(holdKey(id), 'user' satisfies Hold);
    // Also reported below, but only once the operations before this one are through.
    held.catch(() => {});
    serialize(id, async () => {
      await held;
      await stopRun(id);
      await locked(id, async (job) => {
        if (TERMINAL_PHASES.has(job.phase)) return forget(id);
        await store.set(holdKey(id), 'user' satisfies Hold);
        if (isRunnable(job)) await save(pauseJob(job, now()));
      });
    }).catch(report);
  }

  async function cancel(id: string): Promise<void> {
    let pending = cancels.get(id);
    if (!pending) {
      interrupt(id);
      pending = serialize(id, async () => {
        await stopRun(id);
        const result = await locked(id, async (job, claim) => {
          if (TERMINAL_PHASES.has(job.phase)) return undefined;
          // D24: such a job has to run again, to put the missing tracks back.
          const restores = !job.cancelRequested && !!job.pendingReinserts?.length;
          if (restores && !claim.take()) throw busy(job.target.provider);
          await forget(id);
          const cancelled = await cancelJob(job, engine);
          deps.onJob(cancelled);
          if (!isRunnable(cancelled)) return undefined;
          const next = resumeJob(cancelled, now(), { afterRestart: true });
          await save(next);
          return claim.launch(next, job);
        });
        if (result.busy) throw busy(result.busy);
        return result.value;
      });
      cancels.set(id, pending);
      // A second call while the first is still being carried out must not count as a second cancel,
      // which gives up on the tracks that are being restored.
      const clear = () => cancels.delete(id);
      pending.then(clear, clear);
    }
    const launched = await pending;
    await launched?.run.done;
  }

  async function confirm(id: string, decisions: Record<string, ReviewDecision>): Promise<void> {
    const stop = stopCount(id);
    const launched = await serialize(id, async () => {
      if (await stillRunning(id)) return undefined;
      const result = await locked(id, async (job, claim) => {
        if (job.phase !== 'awaiting_review') return undefined;
        if (!claim.take()) throw busy(job.target.provider);
        const confirmed = await confirmReview(job, decisions, engine);
        await store.remove(holdKey(id));
        const next = resumeJob(confirmed, now(), { afterRestart: true });
        await save(next);
        return stop === stopCount(id) ? claim.launch(next, job) : undefined;
      });
      if (result.busy) throw busy(result.busy);
      return result.value;
    });
    await launched?.run.done;
  }

  /** Tries each job in turn; one that fails does not stop the others. */
  async function autoAll(ids: string[], trigger: Trigger): Promise<SyncJob[]> {
    const resumed: SyncJob[] = [];
    for (const id of ids) {
      try {
        const launched = await auto(id, trigger);
        if (launched) resumed.push(launched.job);
      } catch (error) {
        report(error);
      }
    }
    return resumed;
  }

  return {
    /** Runs an active job. Resolves when the run ends; does nothing if it is running already. */
    start: (jobId: string) => request(jobId, false),
    /** Makes a stopped job active again and runs it. */
    resume: (jobId: string, _opts?: { afterRestart?: boolean }) => request(jobId, true),
    pause,
    cancel,
    confirmReview: confirm,
    isRunning: (jobId: string) => runs.has(jobId),
    /** For app start: interrupted jobs, and those whose wait is over. Resolves once they run. */
    async resumeOnStart(): Promise<{ resumed: SyncJob[] }> {
      const stored = await jobs.listActive();
      // The oldest first, if two want the same target.
      const ids = stored.reverse().map((job) => job.id);
      return { resumed: await autoAll(ids, 'start') };
    },
    /** To be called periodically while the app is open. */
    async tick(): Promise<void> {
      if (suspended) return;
      const due: string[] = [];
      for (const job of (await jobs.listActive()).reverse()) {
        const waited =
          (job.resumeAt !== undefined && job.resumeAt <= now()) ||
          (isNetworkPause(job) && now() - job.updatedAt >= RETRY_BASE_MS);
        if (waited || deferred.has(job.id) || (await store.get(holdKey(job.id))) === 'auto') {
          due.push(job.id);
        }
      }
      await autoAll(due, 'tick');
    },
    /**
     * For when the connection is back: jobs paused by the network run now instead of waiting out
     * their delay. Like every automatic resume, leaves a job that the user paused.
     */
    async retryOffline(): Promise<void> {
      const paused = (await jobs.listActive()).reverse().filter(isNetworkPause);
      await autoAll(
        paused.map((job) => job.id),
        'online',
      );
    },
    /** The app went to the background: pauses what runs, to be resumed by `wake`. */
    suspend(): void {
      suspended = true;
      for (const [id, run] of runs) {
        // Already stopping for another reason, such as a pause by the user.
        if (run.controller.signal.aborted || run.ended) continue;
        backgrounded.add(id);
        // Stored, so that the job is also resumed if the app is killed while in the background.
        store.set(holdKey(id), 'auto' satisfies Hold).catch(report);
        run.controller.abort();
      }
    },
    async wake(): Promise<void> {
      if (!suspended) return;
      suspended = false;
      const ids = [...backgrounded];
      backgrounded.clear();
      await autoAll(ids, 'wake');
    },
    onEvent(listener: (event: EngineEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Runner = ReturnType<typeof createRunner>;
