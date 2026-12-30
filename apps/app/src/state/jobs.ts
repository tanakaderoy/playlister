import type { SyncJob } from '@playlister/core';
import { create } from 'zustand';
import { jobsRepo } from '../storage';

interface JobsState {
  jobs: Record<string, SyncJob>;
  /** Ids of the jobs that run here. Another browser tab's runs are not in it. */
  running: Record<string, true>;
  /** True once `loadAll` has finished, so that a missing job does not exist. */
  loaded: boolean;
  upsert(job: SyncJob): void;
  remove(id: string): void;
  setRunning(id: string, running: boolean): void;
  loadAll(): Promise<void>;
}

export const useJobs = create<JobsState>()((set) => ({
  jobs: {},
  running: {},
  loaded: false,
  upsert(job) {
    set((state) => ({ jobs: { ...state.jobs, [job.id]: job } }));
  },
  remove(id) {
    set((state) => {
      const { [id]: _removed, ...jobs } = state.jobs;
      return { jobs };
    });
  },
  setRunning(id, running) {
    set((state) => {
      const { [id]: _previous, ...others } = state.running;
      return { running: running ? { ...others, [id]: true } : others };
    });
  },
  async loadAll() {
    try {
      const stored = await jobsRepo.list();
      set((state) => {
        const jobs = { ...state.jobs };
        // A job may have moved on while the list was being read.
        for (const job of stored) {
          if ((jobs[job.id]?.updatedAt ?? -1) <= job.updatedAt) jobs[job.id] = job;
        }
        return { jobs, loaded: true };
      });
    } catch (error) {
      console.warn('Could not load the jobs.', error);
      set({ loaded: true });
    }
  },
}));
