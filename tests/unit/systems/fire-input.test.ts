import { describe, expect, it } from 'vitest';
import type { GameCommand } from '../../../src/contracts/game';
import {
  InputModel,
  isFireKey
} from '../../../src/platform/input/input-model';
import { createPlayerInput } from '../../../src/platform/input/player-input';
import { FakeDocument } from './fake-dom';

const fires = (cs: GameCommand[]) => cs.filter((c) => c.type === 'player.fire');
const looks = (cs: GameCommand[]) => cs.filter((c) => c.type === 'player.look');
const moves = (cs: GameCommand[]) => cs.filter((c) => c.type === 'player.move');

describe('InputModel：player.fire', () => {
  it('requestFire 會在 drain 送出一次 player.fire，且排在 player.look 之後', () => {
    const m = new InputModel({ mouseSensitivity: 0.01 });
    m.drain();
    m.requestFire();
    m.addLookPixels(10, 0, m.mouseSensitivity);
    const cmds = m.drain();
    expect(cmds.map((c) => c.type)).toEqual(['player.look', 'player.fire']);
    expect(m.drain()).toEqual([]);
  });

  it('停用或 clearAll 會忽略並清空待發開火', () => {
    const m = new InputModel();
    m.drain();
    m.requestFire();
    m.clearAll();
    expect(fires(m.drain())).toEqual([]);
    m.setEnabled(false);
    m.requestFire();
    expect(fires(m.drain())).toEqual([]);
  });

  it('isFireKey 只識別 Space', () => {
    expect(isFireKey('Space')).toBe(true);
    expect(isFireKey('KeyW')).toBe(false);
  });
});

describe('createPlayerInput：桌面與觸控開火', () => {
  function setup(locale: 'zh-TW' | 'en' = 'zh-TW') {
    const doc = new FakeDocument();
    const surface = doc.createElement('canvas');
    doc.body.appendChild(surface);
    const input = createPlayerInput({
      surface: surface as unknown as HTMLElement,
      keyboardTarget: doc.defaultView as unknown as Window,
      controlsContainer: doc.body as unknown as HTMLElement,
      locale
    });
    input.attach();
    input.drain(); // 清空初始 (0, 0) move
    const fireBtn = doc.body.find((el) => el.dataset.inputFire === 'true');
    return { doc, surface, input, fireBtn };
  }

  it('桌面滑鼠左鍵在未鎖定與 Pointer Lock 期間都能開火，右鍵不開火', () => {
    const { doc, surface, input } = setup();

    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 2, pointerId: 1 });
    expect(fires(input.drain())).toEqual([]);

    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire' }]);

    doc.pointerLockElement = surface;
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire' }]);

    input.detach();
  });

  it('Space 鍵可開火，重複按鍵（repeat）不重複觸發', () => {
    const { doc, input } = setup();

    const ev1 = doc.defaultView.dispatch('keydown', { code: 'Space', repeat: false });
    expect(ev1.defaultPrevented).toBe(true);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire' }]);

    doc.defaultView.dispatch('keydown', { code: 'Space', repeat: true });
    expect(fires(input.drain())).toEqual([]);

    input.detach();
  });

  it('觸控開火按鈕依規範渲染雙語文案、尺寸與安全區', () => {
    const zh = setup('zh-TW');
    expect(zh.fireBtn?.textContent).toBe('開火');
    expect(zh.fireBtn?.getAttribute('aria-label')).toBe('開火');
    expect(zh.fireBtn?.style.minWidth).toBe('56px');
    expect(zh.fireBtn?.style.background).toBe('rgba(194, 24, 91, 0.55)');
    expect(zh.fireBtn?.style.right).toContain('safe-area-inset-right');
    expect(zh.fireBtn?.style.bottom).toContain('safe-area-inset-bottom');
    zh.input.detach();

    const en = setup('en');
    expect(en.fireBtn?.textContent).toBe('Fire');
    en.input.detach();
  });

  it('按觸控開火鈕發出 player.fire，且不觸發右側轉視角、不干擾左側搖桿', () => {
    const { surface, input, fireBtn } = setup();
    expect(fireBtn).not.toBeNull();

    // 左側搖桿啟動並往前推
    surface.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 80, clientY: 500 });
    surface.dispatch('pointermove', { pointerType: 'touch', pointerId: 10, clientX: 80, clientY: 444 });
    input.drain();

    // 按住右下角開火鈕並微幅移動手指
    fireBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 20, clientX: 350, clientY: 740 });
    expect(fireBtn!.dataset.pressed).toBe('true');
    fireBtn!.dispatch('pointermove', { pointerType: 'touch', pointerId: 20, clientX: 365, clientY: 730 });
    const cmds = input.drain();

    expect(fires(cmds)).toEqual([{ type: 'player.fire' }]);
    expect(looks(cmds)).toEqual([]);
    expect(moves(cmds)).toEqual([{ type: 'player.move', x: 0, y: 1 }]);

    // 放開開火鈕不影響搖桿
    fireBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 20 });
    expect(fireBtn!.dataset.pressed).toBeUndefined();
    expect(moves(input.drain())).toEqual([{ type: 'player.move', x: 0, y: 1 }]);

    input.detach();
  });

  it('detach 會移除開火鈕與所有監聽，setEnabled(false) 會停用按鈕', () => {
    const { doc, surface, input, fireBtn } = setup();
    input.setEnabled(false);
    expect(fireBtn!.disabled).toBe(true);
    fireBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 30 });
    expect(fires(input.drain())).toEqual([]);

    input.detach();
    expect(doc.body.find((el) => el.dataset.inputFire === 'true')).toBeNull();
    expect(surface.listenerCount()).toBe(0);
    expect(doc.defaultView.listenerCount()).toBe(0);
  });
});
