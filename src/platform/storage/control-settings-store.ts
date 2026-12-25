import {
  CONTROL_SETTINGS_STORAGE_KEY,
  DEFAULT_CONTROL_SETTINGS,
  resolveControlSettings,
  serializeControlSettings,
  type ControlSettings
} from '../../contracts/control-settings';
import type { StorageAdapter } from './local-save-store';

/**
 * S-008 操作設定本機儲存（ADR-007 §1）。
 * - 只讀寫獨立鍵 `fps_html_testing.controls.v1`，絕不觸碰存檔鍵 `fps_html_testing.save.v1`。
 * - 讀取一律經 `resolveControlSettings`：缺少、損壞或非物件都回到預設，不丟例外。
 * - 儲存不可用、被拒或容量不足時，保留記憶體中的設定並回報失敗，不阻止遊戲。
 */

export type ControlSettingsWriteResult =
  | { ok: true }
  | { ok: false; reason: 'unavailable' | 'quota' | 'rejected' };

export interface ControlSettingsStore {
  load(): ControlSettings;
  save(settings: ControlSettings): ControlSettingsWriteResult;
}

export interface ControlSettingsStoreOptions {
  storage?: StorageAdapter | null;
}

function resolveDefaultStorage(): StorageAdapter | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isQuota(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: unknown; code?: unknown };
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

export function createControlSettingsStore(
  options: ControlSettingsStoreOptions = {}
): ControlSettingsStore {
  const explicit = Object.hasOwn(options, 'storage');
  const getStorage = (): StorageAdapter | null =>
    explicit ? (options.storage ?? null) : resolveDefaultStorage();
  let memory: ControlSettings | null = null;

  return {
    load(): ControlSettings {
      const storage = getStorage();
      if (!storage) return memory ? { ...memory } : { ...DEFAULT_CONTROL_SETTINGS };
      try {
        const raw = storage.getItem(CONTROL_SETTINGS_STORAGE_KEY);
        if (raw === null && memory) return { ...memory };
        return resolveControlSettings(raw);
      } catch {
        return memory ? { ...memory } : { ...DEFAULT_CONTROL_SETTINGS };
      }
    },
    save(settings: ControlSettings): ControlSettingsWriteResult {
      const normalized = resolveControlSettings(settings);
      memory = normalized;
      const storage = getStorage();
      if (!storage) return { ok: false, reason: 'unavailable' };
      try {
        storage.setItem(CONTROL_SETTINGS_STORAGE_KEY, serializeControlSettings(normalized));
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: isQuota(error) ? 'quota' : 'rejected' };
      }
    }
  };
}
