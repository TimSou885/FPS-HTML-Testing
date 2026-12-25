import type { WeaponConfig, WeaponsConfig } from '../../contracts/schemas';

/** S-002 既有單發傷害基準（供預設戰術手槍對齊）。 */
export const DEFAULT_PISTOL_DAMAGE = 10;
/** S-002 既有開火冷卻（毫秒，對應 4 發／秒）。 */
export const DEFAULT_PISTOL_COOLDOWN_MS = 250;

export const DEFAULT_WEAPONS_CONFIG: WeaponsConfig = {
  defaultWeaponId: 'tactical_pistol',
  weapons: [
    {
      id: 'tactical_pistol',
      nameKey: 'weapon.tactical_pistol',
      slot: 1,
      fireMode: 'semi' as const,
      damage: DEFAULT_PISTOL_DAMAGE,
      fireRatePerSec: 1000 / DEFAULT_PISTOL_COOLDOWN_MS,
      magazineSize: 12,
      startingReserveAmmo: 48,
      maxReserveAmmo: 96,
      reloadDurationMs: 1400,
      recoilPitch: 0.02,
      recoilYaw: 0.005,
      spreadBase: 0,
      spreadMax: 0.05,
      spreadPerShot: 0.008,
      spreadSprintMultiplier: 1.5,
      spreadAirborneMultiplier: 2,
      headshotMultiplier: 2,
      range: 40
    },
    {
      id: 'assault_rifle',
      nameKey: 'weapon.assault_rifle',
      slot: 2,
      fireMode: 'auto' as const,
      damage: 18,
      fireRatePerSec: 10,
      magazineSize: 30,
      startingReserveAmmo: 90,
      maxReserveAmmo: 180,
      reloadDurationMs: 2100,
      recoilPitch: 0.015,
      recoilYaw: 0.008,
      spreadBase: 0.012,
      spreadMax: 0.06,
      spreadPerShot: 0.004,
      spreadSprintMultiplier: 1.5,
      spreadAirborneMultiplier: 2,
      headshotMultiplier: 1.8,
      range: 80
    }
  ]
};

export interface ResolvedWeaponConfig extends WeaponConfig {
  readonly slot: number;
  readonly fireCooldownMs: number;
}

export interface ResolvedWeaponsTable {
  readonly defaultWeaponId: string;
  readonly ordered: ReadonlyArray<ResolvedWeaponConfig>;
  readonly byId: ReadonlyMap<string, ResolvedWeaponConfig>;
}

export interface WeaponAmmoState {
  ammoInMag: number;
  reserveAmmo: number;
}

function isFinitePositive(n: number): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function isFiniteNonNegative(n: number): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

/**
 * 以純 TypeScript 驗證注入的 WeaponsConfig（核心不引入 Zod runtime 以守住包體預算）。
 */
export function resolveWeaponsConfig(
  config: WeaponsConfig
): ResolvedWeaponsTable {
  if (!config || !Array.isArray(config.weapons) || config.weapons.length === 0) {
    throw new RangeError('WeaponsConfig must contain at least one weapon');
  }

  const byId = new Map<string, ResolvedWeaponConfig>();
  const usedSlots = new Set<number>();
  const resolved: ResolvedWeaponConfig[] = [];

  for (let i = 0; i < config.weapons.length; i += 1) {
    const w = config.weapons[i]!;
    if (typeof w.id !== 'string' || w.id.trim().length === 0) {
      throw new RangeError('Weapon id must be a non-empty string');
    }
    if (byId.has(w.id)) {
      throw new RangeError(`Duplicate weapon id: ${w.id}`);
    }
    const slot = w.slot ?? i + 1;
    if (!Number.isInteger(slot) || slot < 1 || usedSlots.has(slot)) {
      throw new RangeError(`Invalid or duplicate weapon slot: ${String(slot)}`);
    }
    usedSlots.add(slot);

    if (w.fireMode !== 'semi' && w.fireMode !== 'auto') {
      throw new RangeError(`Invalid fireMode for ${w.id}`);
    }
    if (
      !isFinitePositive(w.damage) ||
      !isFinitePositive(w.fireRatePerSec) ||
      !isFinitePositive(w.range) ||
      !Number.isInteger(w.magazineSize) ||
      w.magazineSize < 1 ||
      !Number.isInteger(w.startingReserveAmmo) ||
      w.startingReserveAmmo < 0 ||
      !Number.isInteger(w.reloadDurationMs) ||
      w.reloadDurationMs < 1 ||
      !isFiniteNonNegative(w.recoilPitch) ||
      !isFiniteNonNegative(w.recoilYaw) ||
      !isFiniteNonNegative(w.spreadBase) ||
      !isFiniteNonNegative(w.spreadMax) ||
      w.spreadMax < w.spreadBase ||
      !isFiniteNonNegative(w.spreadPerShot) ||
      !Number.isFinite(w.headshotMultiplier) ||
      w.headshotMultiplier < 1
    ) {
      throw new RangeError(`Invalid numeric fields on weapon ${w.id}`);
    }
    if (
      w.maxReserveAmmo !== undefined &&
      (!Number.isInteger(w.maxReserveAmmo) ||
        w.maxReserveAmmo < w.startingReserveAmmo)
    ) {
      throw new RangeError(`Invalid maxReserveAmmo on weapon ${w.id}`);
    }

    const entry: ResolvedWeaponConfig = Object.freeze({
      ...w,
      slot,
      fireCooldownMs: 1000 / w.fireRatePerSec
    });
    byId.set(entry.id, entry);
    resolved.push(entry);
  }

  if (!byId.has(config.defaultWeaponId)) {
    throw new RangeError(
      `defaultWeaponId not found in weapons: ${config.defaultWeaponId}`
    );
  }

  resolved.sort((a, b) => a.slot - b.slot);

  return {
    defaultWeaponId: config.defaultWeaponId,
    ordered: Object.freeze(resolved),
    byId
  };
}
