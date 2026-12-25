import { describe, expect, expectTypeOf, it } from 'vitest';
import type { CrosshairTargetSnapshot, GameSnapshot } from '../../../src/contracts/game';
import {
  CONTROL_MODES,
  CONTROL_SETTINGS_STORAGE_KEY,
  DEFAULT_AUTO_FIRE_CONFIG,
  DEFAULT_CONTROL_SETTINGS,
  EMPTY_CROSSHAIR_TARGET,
  INITIAL_AUTO_FIRE_STATE,
  S008_LOCALE_KEYS,
  S008_LOCALE_LABELS,
  clampControlSensitivity,
  isControlMode,
  resolveControlSettings,
  serializeControlSettings,
  stepAutoFire,
  type AutoFireState,
  type AutoFireStepInput
} from '../../../src/contracts/game';
import {
  ControlModeSchema,
  ControlSettingsSchema,
  SaveV1Schema
} from '../../../src/contracts/schemas';
import { parseSaveJson } from '../../../src/contracts/save';

/** 自包含的 S-003 舊存檔 fixture，不讀取 tests/fixtures 或 data/。 */
const legacySave = {
  schemaVersion: 1,
  gameVersion: '0.1.0',
  updatedAt: '2026-12-20T00:00:00.000Z',
  player: { level: 1, gold: 0 },
  inventory: [],
  run: {
    seed: 7,
    tick: 120,
    player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 80, maxHp: 100 },
    fireCooldownMs: 0,
    enemies: []
  }
};

const baseSnapshot: GameSnapshot = {
  tick: 0,
  phase: 'playing',
  player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
  inventory: []
};

const onTarget: CrosshairTargetSnapshot = {
  hasUnobstructedEnemy: true,
  enemyInstanceId: 'enemy_1',
  enemyId: 'infantry_rifle',
  distance: 12,
  blockedByCover: false,
  inHeadZone: false
};

const offTarget = EMPTY_CROSSHAIR_TARGET;

const blocked: CrosshairTargetSnapshot = {
  ...onTarget,
  hasUnobstructedEnemy: false,
  blockedByCover: true
};

function input(overrides: Partial<AutoFireStepInput> = {}): AutoFireStepInput {
  return {
    deltaMs: 16,
    controlMode: 'one-hand-right',
    autoFireEnabled: true,
    phase: 'playing',
    target: onTarget,
    ammoInMag: 10,
    reloading: false,
    fireMode: 'auto',
    fireCooldownMs: 0,
    ...overrides
  };
}

function run(state: AutoFireState, steps: AutoFireStepInput[]) {
  const fire: string[] = [];
  let current = state;
  for (const step of steps) {
    const result = stepAutoFire(current, step);
    current = result.state;
    fire.push(...result.fire);
  }
  return { state: current, fire };
}

describe('S-008 control mode contract', () => {
  it('locks the three control modes with two-hand as default', () => {
    expect([...CONTROL_MODES]).toEqual(['two-hand', 'one-hand-right', 'one-hand-left']);
    expect(DEFAULT_CONTROL_SETTINGS.mode).toBe('two-hand');
    for (const mode of CONTROL_MODES) {
      expect(ControlModeSchema.safeParse(mode).success).toBe(true);
      expect(isControlMode(mode)).toBe(true);
    }
    expect(ControlModeSchema.safeParse('one-hand').success).toBe(false);
    expect(isControlMode('left')).toBe(false);
  });

  it('uses a dedicated settings key separate from the save key', () => {
    expect(CONTROL_SETTINGS_STORAGE_KEY).toBe('fps_html_testing.controls.v1');
    expect(CONTROL_SETTINGS_STORAGE_KEY).not.toBe('fps_html_testing.save.v1');
  });
});

describe('S-008 control settings schema', () => {
  it('accepts an empty object and full settings', () => {
    expect(ControlSettingsSchema.safeParse({}).success).toBe(true);
    expect(
      ControlSettingsSchema.safeParse({
        version: 1,
        mode: 'one-hand-left',
        sensitivityMultiplier: 1.5,
        autoFireEnabled: false
      }).success
    ).toBe(true);
  });

  it('rejects unknown keys, bad modes, and out-of-range sensitivity', () => {
    expect(ControlSettingsSchema.safeParse({ mode: 'two-hand', extra: 1 }).success).toBe(false);
    expect(ControlSettingsSchema.safeParse({ mode: 'three-hand' }).success).toBe(false);
    expect(ControlSettingsSchema.safeParse({ sensitivityMultiplier: 0.1 }).success).toBe(false);
    expect(ControlSettingsSchema.safeParse({ sensitivityMultiplier: 2.5 }).success).toBe(false);
    expect(ControlSettingsSchema.safeParse({ sensitivityMultiplier: Number.NaN }).success).toBe(false);
    expect(ControlSettingsSchema.safeParse({ autoFireEnabled: 'yes' }).success).toBe(false);
    expect(ControlSettingsSchema.safeParse({ version: 2 }).success).toBe(false);
  });

  it('resolves missing, corrupt, and partial persisted values without throwing', () => {
    expect(resolveControlSettings(null)).toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(resolveControlSettings('not json')).toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(resolveControlSettings([1])).toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(resolveControlSettings({ version: 9, mode: 'one-hand-left' })).toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(resolveControlSettings({ mode: 'bogus', sensitivityMultiplier: 'x', autoFireEnabled: 1 }))
      .toEqual(DEFAULT_CONTROL_SETTINGS);
    expect(resolveControlSettings('{"mode":"one-hand-right","autoFireEnabled":false}')).toEqual({
      mode: 'one-hand-right',
      sensitivityMultiplier: 1,
      autoFireEnabled: false
    });
    expect(resolveControlSettings({ mode: 'one-hand-left', futureField: true }).mode).toBe('one-hand-left');
  });

  it('clamps sensitivity to the safe range', () => {
    expect(clampControlSensitivity(0.1)).toBe(0.5);
    expect(clampControlSensitivity(9)).toBe(2);
    expect(clampControlSensitivity(Number.POSITIVE_INFINITY)).toBe(1);
    expect(resolveControlSettings({ sensitivityMultiplier: 100 }).sensitivityMultiplier).toBe(2);
  });

  it('round-trips through serialization and the strict schema', () => {
    const raw = serializeControlSettings({ mode: 'one-hand-left', sensitivityMultiplier: 1.25, autoFireEnabled: false });
    const parsed = ControlSettingsSchema.safeParse(JSON.parse(raw));
    expect(parsed.success).toBe(true);
    expect(resolveControlSettings(raw)).toEqual({
      mode: 'one-hand-left',
      sensitivityMultiplier: 1.25,
      autoFireEnabled: false
    });
  });
});

describe('S-008 SaveV1 backward compatibility', () => {
  it('still accepts a legacy save without any control settings', () => {
    expect(SaveV1Schema.safeParse(legacySave).success).toBe(true);
    expect(parseSaveJson(JSON.stringify(legacySave)).ok).toBe(true);
  });

  it('keeps SaveV1 strict: control settings are not a save field', () => {
    expect(SaveV1Schema.safeParse({ ...legacySave, controlSettings: { mode: 'one-hand-right' } }).success).toBe(false);
  });
});

describe('S-008 crosshair target snapshot', () => {
  it('keeps crosshairTarget optional and nullable', () => {
    expectTypeOf<GameSnapshot['crosshairTarget']>().toEqualTypeOf<CrosshairTargetSnapshot | null | undefined>();
    const without: GameSnapshot = baseSnapshot;
    const withNull: GameSnapshot = { ...baseSnapshot, crosshairTarget: null };
    const withTarget: GameSnapshot = { ...baseSnapshot, crosshairTarget: onTarget };
    expect(without.crosshairTarget).toBeUndefined();
    expect(withNull.crosshairTarget).toBeNull();
    expect(withTarget.crosshairTarget?.hasUnobstructedEnemy).toBe(true);
  });

  it('defines an empty target with no enemy', () => {
    expect(EMPTY_CROSSHAIR_TARGET).toEqual({
      hasUnobstructedEnemy: false,
      enemyInstanceId: null,
      enemyId: null,
      distance: null,
      blockedByCover: false,
      inHeadZone: false
    });
  });
});

describe('S-008 auto-fire contract', () => {
  it('locks default debounce and hysteresis values', () => {
    expect(DEFAULT_AUTO_FIRE_CONFIG.acquireDelayMs).toBe(80);
    expect(DEFAULT_AUTO_FIRE_CONFIG.releaseDelayMs).toBe(100);
    expect(DEFAULT_AUTO_FIRE_CONFIG.aimConeRad).toBeGreaterThan(0);
    expect(DEFAULT_AUTO_FIRE_CONFIG.aimConeRad).toBeLessThan(0.2);
    expect(DEFAULT_AUTO_FIRE_CONFIG.releaseDelayMs).toBeGreaterThanOrEqual(DEFAULT_AUTO_FIRE_CONFIG.acquireDelayMs);
  });

  it('waits acquireDelayMs before the first press, then holds for auto weapons', () => {
    const a = stepAutoFire(INITIAL_AUTO_FIRE_STATE, input({ deltaMs: 0 }));
    expect(a.state.status).toBe('acquiring');
    expect(a.fire).toEqual([]);
    const b = stepAutoFire(a.state, input({ deltaMs: 60 }));
    expect(b.state.status).toBe('acquiring');
    expect(b.fire).toEqual([]);
    const c = stepAutoFire(b.state, input({ deltaMs: 20 }));
    expect(c.state.status).toBe('firing');
    expect(c.fire).toEqual(['press']);
    const d = stepAutoFire(c.state, input({ deltaMs: 16 }));
    expect(d.fire).toEqual(['hold']);
  });

  it('cancels acquisition if the target slips away before the delay', () => {
    const a = stepAutoFire(INITIAL_AUTO_FIRE_STATE, input());
    const b = stepAutoFire(a.state, input({ deltaMs: 40, target: offTarget }));
    expect(b.state).toEqual(INITIAL_AUTO_FIRE_STATE);
    expect(b.fire).toEqual([]);
  });

  it('keeps firing through a brief edge graze and releases after releaseDelayMs', () => {
    const firing: AutoFireState = { status: 'firing', elapsedMs: 0, triggerDown: true };
    const slip = stepAutoFire(firing, input({ target: offTarget }));
    expect(slip.state.status).toBe('releasing');
    expect(slip.fire).toEqual(['hold']);
    const back = stepAutoFire(slip.state, input({ deltaMs: 50 }));
    expect(back.state.status).toBe('firing');
    expect(back.fire).toEqual(['hold']);
    const gone = run(firing, [input({ target: offTarget }), input({ deltaMs: 60, target: offTarget }), input({ deltaMs: 40, target: offTarget })]);
    expect(gone.state).toEqual(INITIAL_AUTO_FIRE_STATE);
    expect(gone.fire.at(-1)).toBe('release');
  });

  it('halts immediately on cover, empty magazine, reload, pause, or disabled auto-fire', () => {
    const firing: AutoFireState = { status: 'firing', elapsedMs: 0, triggerDown: true };
    for (const overrides of [
      { target: blocked },
      { ammoInMag: 0 },
      { reloading: true },
      { phase: 'paused' as const },
      { phase: 'game-over' as const },
      { autoFireEnabled: false },
      { controlMode: 'two-hand' as const }
    ]) {
      const result = stepAutoFire(firing, input(overrides));
      expect(result.fire).toEqual(['release']);
      expect(result.state).toEqual(INITIAL_AUTO_FIRE_STATE);
    }
  });

  it('never starts in two-hand mode or when the target snapshot is missing', () => {
    expect(stepAutoFire(INITIAL_AUTO_FIRE_STATE, input({ controlMode: 'two-hand' })).state.status).toBe('idle');
    expect(run(INITIAL_AUTO_FIRE_STATE, [input({ target: null }), input({ target: undefined, deltaMs: 200 })]).fire).toEqual([]);
  });

  it('uses repeated press for semi-auto weapons only when cooldown is ready', () => {
    const firing: AutoFireState = { status: 'firing', elapsedMs: 0, triggerDown: true };
    expect(stepAutoFire(firing, input({ fireMode: 'semi', fireCooldownMs: 0 })).fire).toEqual(['press']);
    expect(stepAutoFire(firing, input({ fireMode: 'semi', fireCooldownMs: 120 })).fire).toEqual([]);
  });

  it('is deterministic and does not mutate its inputs', () => {
    const state = Object.freeze({ ...INITIAL_AUTO_FIRE_STATE });
    const step = Object.freeze(input());
    const first = stepAutoFire(state, step);
    const second = stepAutoFire(state, step);
    expect(first).toEqual(second);
    expect(state).toEqual(INITIAL_AUTO_FIRE_STATE);
  });
});

describe('S-008 locked locale keys', () => {
  it('locks unique pure-label keys with zh-TW and en suggestions', () => {
    expect(new Set(S008_LOCALE_KEYS).size).toBe(S008_LOCALE_KEYS.length);
    expect([...S008_LOCALE_KEYS]).toEqual([
      'settings.controls',
      'settings.controls.mode',
      'settings.controls.two_hand',
      'settings.controls.one_hand_right',
      'settings.controls.one_hand_left',
      'settings.controls.auto_fire',
      'settings.controls.sensitivity',
      'hud.auto_fire'
    ]);
    for (const key of S008_LOCALE_KEYS) {
      const labels = S008_LOCALE_LABELS[key];
      expect(labels['zh-TW'].length).toBeGreaterThan(0);
      expect(labels.en.length).toBeGreaterThan(0);
      expect(labels['zh-TW']).not.toMatch(/\{|\}/);
      expect(labels.en).not.toMatch(/\{|\}/);
    }
  });
});
