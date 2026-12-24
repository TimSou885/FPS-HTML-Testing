import { describe, expect, it } from 'vitest';
import type { GameCommand } from '../../../src/contracts/game';
import {
  InputModel,
  KeyboardMove,
  TouchTracker
} from '../../../src/platform/input/input-model';

type Look = Extract<GameCommand, { type: 'player.look' }>;

const looks = (cs: GameCommand[]) => cs.filter((c): c is Look => c.type === 'player.look');

describe('InputModel：player.move', () => {
  it('第一次 drain 送出停止的 player.move，之後靜止不再重送', () => {
    const m = new InputModel();
    expect(m.drain()).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
    expect(m.drain()).toEqual([]);
  });

  it('移動中每幀送出 player.move，停止後補送一次 (0, 0)', () => {
    const m = new InputModel();
    m.drain();
    m.setMove('keyboard', 0, 1);
    expect(m.drain()).toEqual([{ type: 'player.move', x: 0, y: 1 }]);
    expect(m.drain()).toEqual([{ type: 'player.move', x: 0, y: 1 }]);
    m.clearMove('keyboard');
    expect(m.drain()).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
    expect(m.drain()).toEqual([]);
  });

  it('輸出限制在 -1 至 1，非有限值視為 0', () => {
    const m = new InputModel();
    m.setMove('touch', 5, -5);
    const v = m.currentMove();
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    expect(v.x).toBeGreaterThan(0);
    expect(v.y).toBeLessThan(0);
    m.setMove('touch', Number.NaN, Number.POSITIVE_INFINITY);
    expect(m.currentMove()).toEqual({ x: 0, y: 0 });
  });

  it('鍵盤與觸控同時移動時合成並正規化；放開觸控不取消鍵盤', () => {
    const m = new InputModel();
    m.setMove('keyboard', 0, 1);
    m.setMove('touch', 1, 0);
    const both = m.currentMove();
    expect(both.x).toBeCloseTo(Math.SQRT1_2);
    expect(both.y).toBeCloseTo(Math.SQRT1_2);
    m.clearMove('touch');
    expect(m.currentMove()).toEqual({ x: 0, y: 1 });
  });

  it('放開鍵盤不取消觸控', () => {
    const m = new InputModel();
    m.setMove('touch', -1, 0);
    m.setMove('keyboard', 0, 1);
    m.clearMove('keyboard');
    expect(m.currentMove()).toEqual({ x: -1, y: 0 });
  });
});

describe('InputModel：player.look', () => {
  it('滑鼠向右 → yaw 負（向右轉）；向上 → pitch 正（向上望）', () => {
    const m = new InputModel({ mouseSensitivity: 0.01 });
    m.drain();
    m.addLookPixels(10, -5, m.mouseSensitivity);
    const [look] = looks(m.drain());
    expect(look?.yaw).toBeCloseTo(-0.1);
    expect(look?.pitch).toBeCloseTo(0.05);
  });

  it('同幀多次位移累加，drain 後清空', () => {
    const m = new InputModel({ mouseSensitivity: 0.01 });
    m.drain();
    m.addLookPixels(1, 0, 0.01);
    m.addLookPixels(2, 0, 0.01);
    expect(looks(m.drain())[0]?.yaw).toBeCloseTo(-0.03);
    expect(looks(m.drain())).toEqual([]);
  });

  it('invertY 反轉上下', () => {
    const m = new InputModel({ invertY: true });
    m.drain();
    m.addLookPixels(0, -5, 0.01);
    expect(looks(m.drain())[0]?.pitch).toBeCloseTo(-0.05);
  });

  it('停用時送出一次停止指令並忽略之後的輸入；未 drain 就重新啟用時補送停止指令', () => {
    const m = new InputModel();
    m.drain();
    m.setMove('keyboard', 0, 1);
    m.drain();
    m.setEnabled(false);
    expect(m.drain()).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
    m.setMove('keyboard', 0, 1);
    m.addLookPixels(10, 10, 0.01);
    expect(m.drain()).toEqual([]);
    m.setEnabled(true);
    expect(m.drain()).toEqual([]);

    m.setMove('keyboard', 0, 1);
    m.drain();
    m.setEnabled(false);
    m.setEnabled(true);
    expect(m.drain()).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
  });
});

describe('KeyboardMove', () => {
  it('WASD 與方向鍵對應前後左右', () => {
    const k = new KeyboardMove();
    k.press('KeyW');
    expect(k.vector()).toEqual({ x: 0, y: 1 });
    k.release('KeyW');
    k.press('ArrowDown');
    expect(k.vector()).toEqual({ x: 0, y: -1 });
    k.release('ArrowDown');
    k.press('KeyA');
    expect(k.vector()).toEqual({ x: -1, y: 0 });
    k.release('KeyA');
    k.press('ArrowRight');
    expect(k.vector()).toEqual({ x: 1, y: 0 });
  });

  it('斜向正規化；相反鍵互相抵消；非移動鍵忽略', () => {
    const k = new KeyboardMove();
    k.press('KeyW');
    k.press('KeyD');
    expect(k.vector().x).toBeCloseTo(Math.SQRT1_2);
    expect(k.vector().y).toBeCloseTo(Math.SQRT1_2);
    k.press('KeyS');
    expect(k.vector()).toEqual({ x: 1, y: 0 });
    expect(k.press('Space')).toBe(false);
  });
});

describe('TouchTracker：多點觸控', () => {
  const W = 800;

  it('左側手指為搖桿：向上推為前進，向右推為右平移', () => {
    const t = new TouchTracker({ stickRadius: 50, deadzone: 0 });
    t.start({ pointerId: 1, x: 100, y: 300 }, W);
    const up = t.move({ pointerId: 1, x: 100, y: 250 });
    expect(up.move.x).toBeCloseTo(0);
    expect(up.move.y).toBeCloseTo(1);
    const right = t.move({ pointerId: 1, x: 150, y: 300 });
    expect(right.move.x).toBeCloseTo(1);
    expect(right.move.y).toBeCloseTo(0);
  });

  it('右側手指拖曳產生轉向位移', () => {
    const t = new TouchTracker();
    t.start({ pointerId: 2, x: 600, y: 300 }, W);
    const r = t.move({ pointerId: 2, x: 620, y: 290 });
    expect(r.lookDx).toBe(20);
    expect(r.lookDy).toBe(-10);
    expect(r.moveChanged).toBe(false);
  });

  it('一指搖桿、另一指轉向可同時進行；放開轉向指不影響移動', () => {
    const t = new TouchTracker({ stickRadius: 50, deadzone: 0 });
    t.start({ pointerId: 1, x: 100, y: 300 }, W);
    t.move({ pointerId: 1, x: 100, y: 250 });
    t.start({ pointerId: 2, x: 600, y: 300 }, W);
    const look = t.move({ pointerId: 2, x: 610, y: 300 });
    expect(look.lookDx).toBe(10);
    const endLook = t.end(2);
    expect(endLook.moveChanged).toBe(false);
    const still = t.move({ pointerId: 1, x: 100, y: 250 });
    expect(still.move.y).toBeCloseTo(1);
  });

  it('放開搖桿手指歸零移動，但轉向手指仍可轉向', () => {
    const t = new TouchTracker({ stickRadius: 50, deadzone: 0 });
    t.start({ pointerId: 1, x: 100, y: 300 }, W);
    t.move({ pointerId: 1, x: 100, y: 250 });
    t.start({ pointerId: 2, x: 600, y: 300 }, W);
    const end = t.end(1);
    expect(end.moveChanged).toBe(true);
    expect(end.move).toEqual({ x: 0, y: 0 });
    expect(t.move({ pointerId: 2, x: 590, y: 300 }).lookDx).toBe(-10);
  });

  it('死區內不移動；超出半徑限制為 1', () => {
    const t = new TouchTracker({ stickRadius: 50, deadzone: 0.12 });
    t.start({ pointerId: 1, x: 100, y: 300 }, W);
    expect(t.move({ pointerId: 1, x: 100, y: 297 }).move).toEqual({ x: 0, y: 0 });
    const far = t.move({ pointerId: 1, x: 300, y: 300 }).move;
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1);
  });
});
