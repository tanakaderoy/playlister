import { type AppSettings, DEFAULT_SETTINGS } from '@playlister/core';
import { create } from 'zustand';
import { settingsRepo } from '../storage';

interface SettingsState {
  hydrated: boolean;
  settings: AppSettings;
  hydrate(): Promise<void>;
  update(patch: Partial<Omit<AppSettings, 'v'>>): Promise<void>;
}

export const useSettings = create<SettingsState>()((set) => ({
  hydrated: false,
  settings: DEFAULT_SETTINGS,
  async hydrate() {
    try {
      set({ settings: await settingsRepo.get(), hydrated: true });
    } catch (error) {
      // Unreadable storage must not leave the app on a blank screen.
      console.warn('Could not load settings, using the defaults.', error);
      set({ hydrated: true });
    }
  },
  async update(patch) {
    set((state) => ({ settings: { ...state.settings, ...patch } }));
    await settingsRepo.update(patch);
  },
}));
