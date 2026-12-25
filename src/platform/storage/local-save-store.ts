import {
  parseSaveJson,
  serializeSave,
  type SaveLoadResult,
  type SaveStore,
  type SaveWriteOptions,
  type SaveWriteResult
} from '../../contracts/save';
import type { SaveV1 } from '../../contracts/schemas';

export const DEFAULT_SAVE_STORAGE_KEY = 'fps_html_testing.save.v1';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LocalSaveStoreOptions {
  /** 主存檔槽位鍵名，預設 'fps_html_testing.save.v1'。 */
  storageKey?: string;
  /** 注入儲存實作（測試用）；未提供時安全存取瀏覽器 localStorage。 */
  storage?: StorageAdapter | null;
}

function resolveDefaultStorage(): StorageAdapter | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: unknown; code?: unknown };
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

/**
 * 本機 SaveStore 實作（ADR-003）：
 * - load() 遇損壞／非法／不支援版本存檔時回傳精確錯誤碼，絕不修改或刪除原始資料。
 * - save() 遇既有損壞存檔且未傳 { overwriteCorrupt: true } 時回傳 CORRUPT_EXISTING_SAVE，不覆寫。
 * - 寫入採暫存鍵 -> 讀回驗證 -> 保留有效備份 -> 切換主槽位並驗證讀回。
 */
export function createLocalSaveStore(
  options: LocalSaveStoreOptions = {}
): SaveStore {
  const storageKey = options.storageKey ?? DEFAULT_SAVE_STORAGE_KEY;
  const tempKey = `${storageKey}.tmp`;
  const backupKey = `${storageKey}.bak`;
  const hasExplicitStorage = Object.hasOwn(options, 'storage');

  function getStorage(): StorageAdapter | null {
    if (hasExplicitStorage) {
      return options.storage ?? null;
    }
    return resolveDefaultStorage();
  }

  function safeRemove(storage: StorageAdapter, key: string): void {
    try {
      storage.removeItem(key);
    } catch {
      // 清除暫存失敗不應蓋過主要結果
    }
  }

  function hasRawSave(): boolean {
    const storage = getStorage();
    if (!storage) return false;
    try {
      return storage.getItem(storageKey) !== null;
    } catch {
      return false;
    }
  }

  function load(): SaveLoadResult {
    const storage = getStorage();
    if (!storage) {
      return {
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        message: 'Local storage is unavailable'
      };
    }

    let raw: string | null;
    try {
      raw = storage.getItem(storageKey);
    } catch (error) {
      return {
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        message: errorMessage(error, 'Failed to read local storage')
      };
    }

    if (raw === null) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: 'No save data found'
      };
    }

    return parseSaveJson(raw);
  }

  function save(data: SaveV1, writeOptions?: SaveWriteOptions): SaveWriteResult {
    const serialized = serializeSave(data);
    if (!serialized.ok) {
      return serialized;
    }

    const storage = getStorage();
    if (!storage) {
      return {
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        message: 'Local storage is unavailable'
      };
    }

    let existingRaw: string | null;
    try {
      existingRaw = storage.getItem(storageKey);
    } catch (error) {
      return {
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        message: errorMessage(error, 'Failed to inspect existing save')
      };
    }

    let existingIsValid = false;
    if (existingRaw !== null) {
      const existingParsed = parseSaveJson(existingRaw);
      if (!existingParsed.ok) {
        if (writeOptions?.overwriteCorrupt !== true) {
          return {
            ok: false,
            code: 'CORRUPT_EXISTING_SAVE',
            message: `Existing save is corrupt (${existingParsed.code}) and was not overwritten`
          };
        }
      } else {
        existingIsValid = true;
      }
    }

    try {
      // 1. 先寫暫存並讀回驗證
      storage.setItem(tempKey, serialized.raw);
      const staged = storage.getItem(tempKey);
      if (staged !== serialized.raw || !parseSaveJson(staged).ok) {
        safeRemove(storage, tempKey);
        return {
          ok: false,
          code: 'STORAGE_UNAVAILABLE',
          message: 'Staged save verification failed'
        };
      }

      // 2. 若原存檔有效，盡力保留備份（備份空間不足不阻擋主存檔寫入）
      if (existingIsValid && existingRaw !== null) {
        try {
          storage.setItem(backupKey, existingRaw);
        } catch {
          // 保留主存檔寫入空間
        }
      }

      // 3. 寫入正式槽位並讀回驗證
      storage.setItem(storageKey, serialized.raw);
      const committed = storage.getItem(storageKey);
      safeRemove(storage, tempKey);
      if (committed !== serialized.raw) {
        return {
          ok: false,
          code: 'STORAGE_UNAVAILABLE',
          message: 'Committed save verification failed'
        };
      }

      return { ok: true };
    } catch (error) {
      safeRemove(storage, tempKey);
      if (isQuotaExceededError(error)) {
        return {
          ok: false,
          code: 'QUOTA_EXCEEDED',
          message: errorMessage(error, 'Storage quota exceeded')
        };
      }
      return {
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        message: errorMessage(error, 'Failed to write local storage')
      };
    }
  }

  return {
    hasRawSave,
    load,
    save
  };
}
