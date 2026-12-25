import { describe, expect, it } from 'vitest';
import { createLocalSaveStore } from '../../../src/platform';
import { createGameMenu, createCombatHud } from '../../../src/ui';
import { createControlSettingsPanel, tS008 } from '../../../src/ui/control-settings-panel';
import type { ControlSettings } from '../../../src/contracts/control-settings';
import type { GameSnapshot } from '../../../src/contracts/game';
import { FakeDocument, type FakeElement } from './fake-dom';

function memory() {
  let current: ControlSettings = { mode: 'two-hand', sensitivityMultiplier: 1, autoFireEnabled: true };
  return {
    load: () => ({ ...current }),
    save: (s: ControlSettings) => {
      current = { ...s };
    },
    peek: () => current
  };
}

describe('S-008 設定面板', () => {
  it('切換模式、自動開火與靈敏度並立即保存', () => {
    const doc = new FakeDocument();
    const storage = memory();
    const panel = createControlSettingsPanel({
      doc: doc as unknown as Document,
      locale: 'en',
      storage
    });
    const root = panel.element as unknown as FakeElement;
    const right = root.find((el) => el.dataset.controlsMode === 'one-hand-right')!;
    right.dispatch('click');
    expect(storage.peek().mode).toBe('one-hand-right');
    expect(right.getAttribute('aria-checked')).toBe('true');

    const left = root.find((el) => el.dataset.controlsMode === 'one-hand-left')!;
    left.dispatch('click');
    expect(panel.getSettings().mode).toBe('one-hand-left');

    const auto = root.find((el) => el.dataset.controlsAutoFire === 'true')!;
    expect(auto.getAttribute('aria-checked')).toBe('true');
    auto.dispatch('click');
    expect(storage.peek().autoFireEnabled).toBe(false);
    expect(auto.textContent + (auto.children.map((c) => c.textContent).join(''))).toContain('Off');

    const slider = root.find((el) => el.dataset.controlsSensitivity === 'true')! as FakeElement & { value: string };
    slider.value = '1.6';
    slider.dispatch('input');
    expect(storage.peek().sensitivityMultiplier).toBe(1.6);
    panel.dispose();
    expect(root.parentNode).toBeNull();
  });

  it('暫停選單包含操作設定，dispose 會移除', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const menu = createGameMenu({
      container: container as unknown as HTMLElement,
      saveStore: createLocalSaveStore({ storage: null }),
      onCommand: () => ({ ok: true }),
      locale: 'zh-TW',
      keyboardTarget: doc.defaultView as unknown as EventTarget
    });
    const panel = container.find((el) => el.dataset.controlsSettings === 'true');
    expect(panel).not.toBeNull();
    const heading = panel!.find((el) => el.dataset.controlsHeading === 'true');
    expect(heading!.textContent).toBe('操作設定');
    menu.dispose();
    expect(container.find((el) => el.dataset.controlsSettings === 'true')).toBeNull();
  });

  it('en 未知鍵不回退中文', () => {
    expect(tS008('en', 'settings.controls.one_hand_right')).toBe('One-Hand (Right)');
    expect(tS008('en', 'missing.s008.key')).not.toMatch(/[\u4e00-\u9fff]/);
    expect(tS008('zh-TW', 'hud.auto_fire')).toBe('自動開火');
  });
});

describe('S-008 hud.auto_fire 提示', () => {
  it('預設雙手模式不顯示', () => {
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const hud = createCombatHud({
      container: container as unknown as HTMLElement,
      locale: 'en'
    });
    hud.update({
      tick: 1,
      phase: 'playing',
      player: { x: 0, y: 0, z: 1.6, facing: 0, pitch: 0, hp: 100, maxHp: 100 },
      inventory: []
    } as GameSnapshot);
    const el = container.find((e) => e.dataset.hudAutoFire === 'true');
    expect(el).not.toBeNull();
    expect(el!.style.display).toBe('none');
    hud.dispose();
  });
});
