import { SaveV1Schema, type SaveV1 } from './schemas';

export const CURRENT_SAVE_SCHEMA_VERSION = 1 as const;

export type SaveLoadErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_JSON'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_SCHEMA'
  | 'STORAGE_UNAVAILABLE';

export type SaveWriteErrorCode =
  | 'INVALID_SCHEMA'
  | 'CORRUPT_EXISTING_SAVE'
  | 'STORAGE_UNAVAILABLE'
  | 'QUOTA_EXCEEDED';

export type SaveLoadResult =
  | { ok: true; save: SaveV1 }
  | { ok: false; code: SaveLoadErrorCode; message: string };

export type SaveWriteResult =
  | { ok: true }
  | { ok: false; code: SaveWriteErrorCode; message: string };

export type SaveSerializeResult =
  | { ok: true; raw: string }
  | { ok: false; code: 'INVALID_SCHEMA'; message: string };

export interface SaveWriteOptions {
  /**
   * 若本機已有無法解析的損壞存檔，預設拒絕寫入並回傳 `CORRUPT_EXISTING_SAVE`，
   * 避免靜默覆蓋。僅於玩家明確確認覆蓋時傳入 `true`。
   */
  overwriteCorrupt?: boolean;
}

export interface SaveStore {
  /** 檢查本機是否有任何已存原始資料（含可能損壞的資料）。 */
  hasRawSave(): boolean;
  /** 讀取並以 Zod 驗證存檔；損壞時回傳明確錯誤碼，絕不修改或刪除原始資料。 */
  load(): SaveLoadResult;
  /** 驗證並寫入存檔；既有存檔損壞且未明確授權覆蓋時回傳 `CORRUPT_EXISTING_SAVE`。 */
  save(data: SaveV1, options?: SaveWriteOptions): SaveWriteResult;
}

/**
 * 解析並驗證存檔 JSON 字串。純函式，不存取 DOM 或儲存媒體。
 */
export function parseSaveJson(raw: string): SaveLoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      code: 'INVALID_JSON',
      message: error instanceof Error ? error.message : 'Invalid JSON'
    };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      message: 'Save payload must be a JSON object'
    };
  }

  const version = (parsed as Record<string, unknown>).schemaVersion;
  if (typeof version === 'number' && version !== CURRENT_SAVE_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_VERSION',
      message: `Unsupported save schemaVersion: ${String(version)}`
    };
  }

  const result = SaveV1Schema.safeParse(parsed);
  if (!result.success) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      message: result.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ')
    };
  }

  return { ok: true, save: result.data };
}

/**
 * 先以 SaveV1Schema 驗證再序列化成 JSON 字串，避免寫出不合法存檔。
 */
export function serializeSave(data: SaveV1): SaveSerializeResult {
  const result = SaveV1Schema.safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      message: result.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ')
    };
  }

  return { ok: true, raw: JSON.stringify(result.data) };
}
