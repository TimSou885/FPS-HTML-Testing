import { describe, expect, it } from 'vitest';
import type { GameCommand, GameSnapshot } from '../../../src/contracts/game';
import type { ControlSettings } from '../../../src/contracts/control-settings';
import { createPlayerInput } from '../../../src/platform/input/player-input';
import { createLocalSaveStore } from '../../../src/platform';
import { createCombatHud, createGameMenu } from '../../../src/ui';
import { createControlSettingsPanel } from '../../../src/ui/control-settings-panel';
import { FakeDocument, type FakeElement } from './fake-dom';

const fires = (cmds: GameCommand[]) =>
  cmds.filter((c): c is Extract<GameCommand, { type: 'player.fire' }> => c.type === 'player.fire').map((c) => c.trigger);

function setup() {
  const doc = new FakeDocument();
  const surface = doc.createElement('canvas');
  doc.body.appendChild(surface);
  const input = createPlayerInput({
    surface: surface as unknown as HTMLElement,
    keyboardTarget: doc.defaultView as unknown as Window,
    controlsContainer: doc.body as unknown as HTMLElement,
    locale: 'en'
  });
  input.attach();
  const find = (pred: (el: FakeElement) => boolean) => doc.body.find(pred);
  return {
    input,
    fireBtn: find((el) => el.dataset.inputFire === 'true')!
  };
}

function snap(tick: number, fireMode: 'semi' | 'auto' = 'auto'): GameSnapshot {
  return {
    tick,
    phase: 'playing',
    player: {
      x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100,
      weapon: {
        loadout: [],
        weaponId: fireMode === 'semi' ? 'tactical_pistol' : 'assault_rifle',
        fireMode, ammoInMag: 10, magazineSize: 12, reserveAmmo: 40,
        reloading: false, reloadProgress: 0, spread: 0, recoilPitch: 0
      }
    },
    inventory: [],
    crosshairTarget: {
      hasUnobstructedEnemy: true, enemyInstanceId: 'e1', enemyId: 'grunt',
      distance: 5, blockedByCover: false, inHeadZone: false
    }
  } as unknown as GameSnapshot;
}

const oneHand = (mode: 'one-hand-right' | 'one-hand-left', autoFireEnabled: boolean): ControlSettings => ({
  mode, sensitivityMultiplier: 1, autoFireEnabled
});

describe('S-008 rework B2: manual fire button when auto-fire off', () => {
  for (const mode of ['one-hand-right', 'one-hand-left'] as const) {
    it(mode + ': visible and fires when autoFireEnabled false, hidden when true', () => {
      const { input, fireBtn } = setup();
      input.setControlSettings!(oneHand(mode, false));
      expect(fireBtn.style.display).toBe('flex');
      if (mode === 'one-hand-left') {
        expect(fireBtn.style.left).toContain('safe-area-inset-left');
        expect(fireBtn.style.right).toBe('auto');
      } else {
        expect(fireBtn.style.right).toContain('safe-area-inset-right');
        expect(fireBtn.style.left).toBe('auto');
      }
      input.drain();
      fireBtn.dispatch('pointerdown', { pointerType: 'touch', pointerId: 5 });
      expect(fires(input.drain())).toEqual(['press']);
      expect(fires(input.drain())).toEqual(['hold']);
      fireBtn.dispatch('pointerup', { pointerType: 'touch', pointerId: 5 });
      expect(fires(input.drain())).toEqual(['release']);

      input.setControlSettings!(oneHand(mode, true));
      expect(fireBtn.style.display).toBe('none');
      input.setControlSettings!(oneHand(mode, false));
      expect(fireBtn.style.display).toBe('flex');
      input.setControlSettings!({ mode: 'two-hand', sensitivityMultiplier: 1, autoFireEnabled: true });
      expect(fireBtn.style.display).toBe('flex');
      expect(fireBtn.style.right).toContain('20px');
    });
  }
});

describe('S-008 rework B3: auto-fire trigger sync', () => {
  function lock(fireMode: 'semi' | 'auto') {
    const ctx = setup();
    ctx.input.setControlSettings!(oneHand('one-hand-right', true));
    ctx.input.drain();
    ctx.input.updateSnapshot!(snap(1, fireMode), 0);
    ctx.input.updateSnapshot!(snap(2, fireMode), 100);
    return ctx;
  }

  it('semi -> auto while locked re-presses the auto trigger and holds', () => {
    const { input } = lock('semi');
    expect(fires(input.drain())).toEqual(['press']);
    input.updateSnapshot!(snap(3, 'auto'), 16);
    input.updateSnapshot!(snap(4, 'auto'), 0);
    input.updateSnapshot!(snap(5, 'auto'), 100);
    expect(fires(input.drain())).toContain('press');
    input.updateSnapshot!(snap(6, 'auto'), 16);
    expect(fires(input.drain())).toEqual(['hold']);
  });

  it('auto -> semi while firing releases first', () => {
    const { input } = lock('auto');
    expect(fires(input.drain())).toEqual(['press']);
    input.updateSnapshot!(snap(3, 'semi'), 16);
    const cmds = fires(input.drain());
    expect(cmds[0]).toBe('release');
    expect(cmds).not.toContain('hold');
  });

  it('setEnabled(false) then true while auto-firing releases and re-presses', () => {
    const { input } = lock('auto');
    expect(fires(input.drain())).toEqual(['press']);
    input.setEnabled(false);
    input.setEnabled(true);
    expect(fires(input.drain())).toContain('release');
    input.updateSnapshot!(snap(3, 'auto'), 16);
    input.updateSnapshot!(snap(4, 'auto'), 100);
    expect(fires(input.drain())).toContain('press');
    input.updateSnapshot!(snap(5, 'auto'), 16);
    expect(fires(input.drain())).toEqual(['hold']);
  });
});

describe('S-008 rework B1: public API instead of window events', () => {
  it('menu onControlSettingsChange and HUD setControlSettings', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const seen: ControlSettings[] = [];
    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore: createLocalSaveStore({ storage: null }),
      onCommand: () => ({ ok: true }),
      locale: 'en',
      keyboardTarget: doc.defaultView as unknown as EventTarget,
      onControlSettingsChange: (s) => seen.push(s)
    });
    const left = container.find((el) => el.dataset.controlsMode === 'one-hand-left')!;
    left.dispatch('click');
    expect(seen.at(-1)?.mode).toBe('one-hand-left');
    expect(menu.getControlSettings!().mode).toBe('one-hand-left');
    menu.dispose();

    const hud = createCombatHud({ container: container as unknown as HTMLElement, locale: 'en' });
    hud.update(snap(1));
    const indicator = container.find((el) => el.dataset.hudAutoFire === 'true')!;
    hud.setControlSettings!(oneHand('one-hand-right', true));
    expect(indicator.style.display).toBe('block');
    hud.setControlSettings!({ mode: 'two-hand', sensitivityMultiplier: 1, autoFireEnabled: true });
    expect(indicator.style.display).toBe('none');
    hud.dispose();
  });

  it('two settings panels get distinct DOM ids', () => {
    const doc = new FakeDocument();
    const a = createControlSettingsPanel({ doc: doc as unknown as Document, locale: 'en' });
    const b = createControlSettingsPanel({ doc: doc as unknown as Document, locale: 'en' });
    const idOf = (p: typeof a) =>
      ((p.element as unknown as FakeElement).find((el) => el.dataset.controlsSensitivity === 'true') as unknown as { id?: string; attributes: Map<string,string> });
    expect(idOf(a).id ?? idOf(a).attributes.get('id')).toBeTruthy();
    expect(idOf(a).id ?? idOf(a).attributes.get('id')).not.toBe(idOf(b).id ?? idOf(b).attributes.get('id'));
    a.dispose();
    b.dispose();
  });
});
