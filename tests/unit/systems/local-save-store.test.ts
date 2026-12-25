import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSaveJson } from '../../../src/contracts/save';
import type { SaveV1 } from '../../../src/contracts/schemas';
import {
  createLocalSaveStore,
  DEFAULT_SAVE_STORAGE_KEY,
  type StorageAdapter
} from '../../../src/platform';

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures/saves');

function readFixture(name: string): string {
  return readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
}

class MemoryStorage implements StorageAdapter {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const VALID_SAVE: SaveV1 = JSON.parse(readFixture('v1-s003-run.json')) as SaveV1;

describe('createLocalSaveStore', () => {
  it('returns NOT_FOUND when empty and hasRawSave is false', () => {
    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    expect(store.hasRawSave()).toBe(false);
    expect(store.load()).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('loads v1-legacy fixture without run', () => {
    const storage = new MemoryStorage();
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, readFixture('v1-legacy.json'));
    const store = createLocalSaveStore({ storage });
    expect(store.hasRawSave()).toBe(true);
    const loaded = store.load();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.save.schemaVersion).toBe(1);
      expect(loaded.save.run).toBeUndefined();
      expect(loaded.save.inventory).toEqual([{ itemId: 'medkit', quantity: 2 }]);
    }
  });

  it('loads v1-s003-run fixture with full run state', () => {
    const storage = new MemoryStorage();
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, readFixture('v1-s003-run.json'));
    const store = createLocalSaveStore({ storage });
    const loaded = store.load();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.save.run?.seed).toBe(42);
      expect(loaded.save.run?.tick).toBe(180);
      expect(loaded.save.run?.enemies).toHaveLength(1);
      expect(loaded.save.run?.enemies[0]?.enemyId).toBe('drone_basic');
    }
  });

  it.each([
    ['corrupt-invalid-json.txt', 'INVALID_JSON'],
    ['corrupt-unsupported-version.json', 'UNSUPPORTED_VERSION'],
    ['corrupt-invalid-schema.json', 'INVALID_SCHEMA']
  ] as const)('load() returns %s -> %s and never modifies raw storage', (file, expectedCode) => {
    const raw = readFixture(file);
    const storage = new MemoryStorage();
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, raw);
    const store = createLocalSaveStore({ storage });

    expect(store.hasRawSave()).toBe(true);
    const loaded = store.load();
    expect(loaded).toMatchObject({ ok: false, code: expectedCode });
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(raw);
    expect([...storage.map.keys()]).toEqual([DEFAULT_SAVE_STORAGE_KEY]);
  });

  it.each([
    'corrupt-invalid-json.txt',
    'corrupt-unsupported-version.json',
    'corrupt-invalid-schema.json'
  ])('save() refuses to silently overwrite %s and only overwrites with overwriteCorrupt: true', (file) => {
    const raw = readFixture(file);
    const storage = new MemoryStorage();
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, raw);
    const store = createLocalSaveStore({ storage });

    // Without confirmation: rejected and raw untouched
    const blocked = store.save(VALID_SAVE);
    expect(blocked).toMatchObject({ ok: false, code: 'CORRUPT_EXISTING_SAVE' });
    expect(storage.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(raw);

    // With explicit confirmation: succeeds and round-trips
    const confirmed = store.save(VALID_SAVE, { overwriteCorrupt: true });
    expect(confirmed).toEqual({ ok: true });
    expect(storage.getItem(`${DEFAULT_SAVE_STORAGE_KEY}.tmp`)).toBeNull();
    const reloaded = store.load();
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(reloaded.save).toEqual(VALID_SAVE);
    }
  });

  it('stages temp write, keeps valid backup, and cleans up temp key on valid save', () => {
    const storage = new MemoryStorage();
    const legacyRaw = readFixture('v1-legacy.json');
    storage.setItem(DEFAULT_SAVE_STORAGE_KEY, legacyRaw);
    const store = createLocalSaveStore({ storage });

    const res = store.save(VALID_SAVE);
    expect(res).toEqual({ ok: true });
    expect(storage.getItem(`${DEFAULT_SAVE_STORAGE_KEY}.tmp`)).toBeNull();
    expect(storage.getItem(`${DEFAULT_SAVE_STORAGE_KEY}.bak`)).toBe(legacyRaw);
    expect(store.load()).toEqual({ ok: true, save: VALID_SAVE });
  });

  it('rejects invalid SaveV1 payload with INVALID_SCHEMA before touching storage', () => {
    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    const badSave = { ...VALID_SAVE, gameVersion: '' } as SaveV1;
    expect(store.save(badSave)).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
    expect(storage.map.size).toBe(0);
  });

  it('handles STORAGE_UNAVAILABLE when storage is null or throws SecurityError', () => {
    const nullStore = createLocalSaveStore({ storage: null });
    expect(nullStore.hasRawSave()).toBe(false);
    expect(nullStore.load()).toMatchObject({ ok: false, code: 'STORAGE_UNAVAILABLE' });
    expect(nullStore.save(VALID_SAVE)).toMatchObject({ ok: false, code: 'STORAGE_UNAVAILABLE' });

    const throwingStorage: StorageAdapter = {
      getItem() {
        const err = new Error('Access denied');
        err.name = 'SecurityError';
        throw err;
      },
      setItem() {
        throw new Error('Access denied');
      },
      removeItem() {
        throw new Error('Access denied');
      }
    };
    const secStore = createLocalSaveStore({ storage: throwingStorage });
    expect(secStore.hasRawSave()).toBe(false);
    expect(secStore.load()).toMatchObject({ ok: false, code: 'STORAGE_UNAVAILABLE' });
    expect(secStore.save(VALID_SAVE)).toMatchObject({ ok: false, code: 'STORAGE_UNAVAILABLE' });
  });

  it('handles QUOTA_EXCEEDED without destroying existing primary save', () => {
    const existingRaw = readFixture('v1-legacy.json');
    const inner = new MemoryStorage();
    inner.setItem(DEFAULT_SAVE_STORAGE_KEY, existingRaw);
    const quotaStorage: StorageAdapter = {
      getItem: (k) => inner.getItem(k),
      removeItem: (k) => inner.removeItem(k),
      setItem() {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
    };
    const store = createLocalSaveStore({ storage: quotaStorage });
    expect(store.save(VALID_SAVE)).toMatchObject({ ok: false, code: 'QUOTA_EXCEEDED' });
    expect(inner.getItem(DEFAULT_SAVE_STORAGE_KEY)).toBe(existingRaw);
    expect(inner.getItem(`${DEFAULT_SAVE_STORAGE_KEY}.tmp`)).toBeNull();
  });

  it('parses and round-trips S-004 valid save fixture (v1-s004-run.json) with weapon, score, combo & movement fields', () => {
    const raw = readFixture('v1-s004-run.json');
    const parsed = parseSaveJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.save.run?.activeWeaponId).toBe('assault_rifle');
    expect(parsed.save.run?.weapons).toHaveLength(2);
    expect(parsed.save.run?.score).toBe(450);
    expect(parsed.save.run?.combo).toBe(3);
    expect(parsed.save.run?.maxCombo).toBe(4);
    expect(parsed.save.run?.sprinting).toBe(true);
    expect(parsed.save.run?.grounded).toBe(false);

    const storage = new MemoryStorage();
    const store = createLocalSaveStore({ storage });
    expect(store.save(parsed.save)).toEqual({ ok: true });
    const reloaded = store.load();
    expect(reloaded).toEqual({ ok: true, save: parsed.save });
  });
});
