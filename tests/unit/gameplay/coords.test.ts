import { describe, expect, it } from 'vitest';
import {
  EYE_FORWARD_DISTANCE,
  coreToThree,
  firstPersonCameraPose,
  interpolateSnapshots
} from '../../../src/engine/coords';
import type { GameSnapshot } from '../../../src/contracts/game';

function snap(
  tick: number,
  p: Partial<GameSnapshot['player']>
): GameSnapshot {
  return Object.freeze({
    tick,
    phase: 'playing' as const,
    player: Object.freeze({
      x: 0,
      y: 0,
      z: 1.6,
      facing: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      ...p
    }),
    inventory: Object.freeze([])
  });
}

describe('core to Three.js coordinates', () => {
  it('maps core height z to Three.js Y and keeps the ground plane horizontal', () => {
    expect(coreToThree(1, 2, 3)).toEqual({ x: 1, y: 3, z: -2 });
  });
});

describe('first-person camera pose', () => {
  it('places the camera at the player eye position', () => {
    const pose = firstPersonCameraPose(snap(0, { x: 4, y: -2, z: 1.6 }).player);
    expect(pose.position).toEqual({ x: 4, y: 1.6, z: 2 });
  });

  it('looks along core +x when facing is 0', () => {
    const pose = firstPersonCameraPose(snap(0, { facing: 0 }).player);
    expect(pose.direction.x).toBeCloseTo(1, 9);
    expect(pose.direction.y).toBeCloseTo(0, 9);
    expect(pose.direction.z).toBeCloseTo(0, 9);
    const target = pose.target;
    expect(target.x).toBeCloseTo(EYE_FORWARD_DISTANCE, 9);
  });

  it('looks along core +y (Three.js -Z) when facing is π/2', () => {
    const pose = firstPersonCameraPose(snap(0, { facing: Math.PI / 2 }).player);
    expect(pose.direction.x).toBeCloseTo(0, 9);
    expect(pose.direction.z).toBeCloseTo(-1, 9);
  });

  it('looks up for positive pitch and down for negative pitch', () => {
    const up = firstPersonCameraPose(snap(0, { pitch: 0.5 }).player);
    const down = firstPersonCameraPose(snap(0, { pitch: -0.5 }).player);
    expect(up.direction.y).toBeCloseTo(Math.sin(0.5), 9);
    expect(down.direction.y).toBeCloseTo(-Math.sin(0.5), 9);
  });

  it('follows position and orientation changes', () => {
    const a = firstPersonCameraPose(snap(0, {}).player);
    const b = firstPersonCameraPose(snap(1, { x: 3, facing: 1 }).player);
    expect(b.position.x).not.toBe(a.position.x);
    expect(b.direction.x).not.toBeCloseTo(a.direction.x, 6);
  });
});

describe('snapshot interpolation', () => {
  it('interpolates position linearly and does not mutate inputs', () => {
    const prev = snap(0, { x: 0, y: 0 });
    const next = snap(1, { x: 2, y: 4 });
    const mid = interpolateSnapshots(prev, next, 0.5);
    expect(mid.player.x).toBeCloseTo(1, 9);
    expect(mid.player.y).toBeCloseTo(2, 9);
    expect(prev.player.x).toBe(0);
    expect(next.player.x).toBe(2);
    expect(Object.isFrozen(mid)).toBe(true);
  });

  it('interpolates facing across the 0 / 2π wrap along the shorter arc', () => {
    const prev = snap(0, { facing: Math.PI * 2 - 0.2 });
    const next = snap(1, { facing: 0.2 });
    const mid = interpolateSnapshots(prev, next, 0.5);
    const f = mid.player.facing;
    const distToZero = Math.min(f, Math.PI * 2 - f);
    expect(distToZero).toBeLessThan(1e-9);
  });

  it('clamps alpha to [0, 1] and returns the latest snapshot for non-consecutive ticks', () => {
    const prev = snap(0, { x: 0 });
    const next = snap(1, { x: 10 });
    expect(interpolateSnapshots(prev, next, -1).player.x).toBe(0);
    expect(interpolateSnapshots(prev, next, 5).player.x).toBe(10);
    const jump = snap(9, { x: 7 });
    expect(interpolateSnapshots(prev, jump, 0.5).player.x).toBe(7);
  });
});

describe('S-004 camera eyeHeight and recoil pose', () => {
  it('uses eyeHeight when provided to reflect jump height', () => {
    const pose = firstPersonCameraPose(
      snap(0, { x: 1, y: 2, z: 2.4, eyeHeight: 2.4 }).player
    );
    expect(pose.position).toEqual({ x: 1, y: 2.4, z: -2 });
  });

  it('applies read-only weapon recoilPitch and recoilYaw offsets to camera direction', () => {
    const base = firstPersonCameraPose(snap(0, { facing: 0, pitch: 0 }).player);
    const kicked = firstPersonCameraPose(
      snap(1, {
        facing: 0,
        pitch: 0,
        weapon: Object.freeze({
          weaponId: 'tactical_pistol',
          fireMode: 'semi',
          ammoInMag: 11,
          magazineSize: 12,
          reserveAmmo: 48,
          reloading: false,
          reloadProgress: 0,
          spread: 0.01,
          recoilPitch: 0.05,
          recoilYaw: 0.02,
          loadout: Object.freeze([])
        })
      }).player
    );
    expect(kicked.direction.y).toBeGreaterThan(base.direction.y);
    expect(kicked.direction.y).toBeCloseTo(Math.sin(0.05), 6);
    expect(kicked.direction.z).toBeCloseTo(-Math.sin(0.02) * Math.cos(0.05), 6);
  });

  it('interpolates eyeHeight and weapon recoil across consecutive ticks', () => {
    const prev = snap(1, {
      z: 1.6,
      eyeHeight: 1.6,
      weapon: Object.freeze({
        weaponId: 'tactical_pistol',
        fireMode: 'semi',
        ammoInMag: 11,
        magazineSize: 12,
        reserveAmmo: 48,
        reloading: false,
        reloadProgress: 0,
        spread: 0.02,
        recoilPitch: 0.04,
        recoilYaw: -0.02,
        loadout: Object.freeze([])
      })
    });
    const next = snap(2, {
      z: 2.0,
      eyeHeight: 2.0,
      weapon: Object.freeze({
        weaponId: 'tactical_pistol',
        fireMode: 'semi',
        ammoInMag: 11,
        magazineSize: 12,
        reserveAmmo: 48,
        reloading: false,
        reloadProgress: 0,
        spread: 0.01,
        recoilPitch: 0.02,
        recoilYaw: 0,
        loadout: Object.freeze([])
      })
    });
    const mid = interpolateSnapshots(prev, next, 0.5);
    expect(mid.player.eyeHeight).toBeCloseTo(1.8, 6);
    expect(mid.player.weapon?.recoilPitch).toBeCloseTo(0.03, 6);
    expect(mid.player.weapon?.recoilYaw).toBeCloseTo(-0.01, 6);
    expect(mid.player.weapon?.spread).toBeCloseTo(0.015, 6);
  });
});
