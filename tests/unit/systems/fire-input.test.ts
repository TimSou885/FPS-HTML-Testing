import { describe, expect, it } from 'vitest';
import type { GameCommand } from '../../../src/contracts/game';
import {
  InputModel,
  isCycleWeaponKey,
  isFireKey,
  isJumpKey,
  isReloadKey,
  isSprintKey,
  weaponSlotIndexFromKey
} from '../../../src/platform/input/input-model';
import { createPlayerInput } from '../../../src/platform/input/player-input';
import { FakeDocument } from './fake-dom';

const fires = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.fire');
const looks = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.look');
const moves = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.move');
const reloads = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.reload');
const switches = (cmds: GameCommand[]) => cmds.filter((c) => c.type === 'player.switchWeapon');

describe('InputModel：S-004 開火扳機、衝刺、跳躍、換彈與切槍', () => {
  it('press / hold / release 狀態機正確轉換，且排在 player.look 之後', () => {
    const model = new InputModel({ mouseSensitivity: 0.01 });
    model.addLookPixels(10, 0, model.mouseSensitivity);
    model.pressFire('mouse');
    const first = model.drain();
    expect(first.map((c) => c.type)).toEqual(['player.move', 'player.look', 'player.fire']);
    expect(fires(first)).toEqual([{ type: 'player.fire', trigger: 'press' }]);

    // 持續按住下一幀輸出 hold
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);

    // 放開輸出 release，再下一幀不再輸出
    model.releaseFire('mouse');
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(model.drain())).toEqual([]);
  });

  it('同一幀內快速點擊會同時輸出 press 與 release', () => {
    const model = new InputModel();
    model.pressFire('mouse');
    model.releaseFire('mouse');
    expect(fires(model.drain())).toEqual([
      { type: 'player.fire', trigger: 'press' },
      { type: 'player.fire', trigger: 'release' }
    ]);
  });

  it('原地不動時按跳躍與衝刺亦會送出帶 sprint / jump 的 player.move', () => {
    const model = new InputModel();
    // 先消耗初始 (0, 0)
    expect(moves(model.drain())).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
    expect(moves(model.drain())).toEqual([]);

    // 原地跳躍
    model.requestJump();
    expect(moves(model.drain())).toEqual([{ type: 'player.move', x: 0, y: 0, jump: true }]);
    // 跳躍為邊緣觸發，下一幀不再重送
    expect(moves(model.drain())).toEqual([]);

    // 原地按住衝刺
    model.setSprint('keyboard', true);
    expect(moves(model.drain())).toEqual([{ type: 'player.move', x: 0, y: 0, sprint: true }]);
    // 放開衝刺送 sprint: false
    model.setSprint('keyboard', false);
    expect(moves(model.drain())).toEqual([{ type: 'player.move', x: 0, y: 0, sprint: false }]);
  });

  it('停用或 clearAll 時忽略輸入；clearAll(true) 會送出 release 防止連發卡住', () => {
    const model = new InputModel();
    model.pressFire('mouse');
    model.drain();
    model.clearAll(true);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);

    model.setEnabled(false);
    model.requestFire();
    model.requestJump();
    model.requestReload();
    model.requestSwitchWeapon('assault_rifle');
    expect(model.drain()).toEqual([{ type: 'player.move', x: 0, y: 0 }]);
  });

  it('鍵盤輔助判定函式符合 S-004 鍵位配置', () => {
    expect(isFireKey('Space')).toBe(false);
    expect(isJumpKey('Space')).toBe(true);
    expect(isSprintKey('ShiftLeft')).toBe(true);
    expect(isSprintKey('ShiftRight')).toBe(true);
    expect(isReloadKey('KeyR')).toBe(true);
    expect(isCycleWeaponKey('KeyQ')).toBe(true);
    expect(weaponSlotIndexFromKey('Digit1')).toBe(0);
    expect(weaponSlotIndexFromKey('Digit2')).toBe(1);
    expect(weaponSlotIndexFromKey('KeyW')).toBe(-1);
  });

  it('按住連發時停用再啟用，重新啟用後第一次 drain 仍送出 release（不卡連發）', () => {
    const model = new InputModel();
    model.pressFire('mouse');
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);

    model.setEnabled(false);
    model.setEnabled(true);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(model.drain())).toEqual([]);
  });

  it('觸控來源按住時停用再啟用同樣保留 release；停用期間 drain 也會送出 release', () => {
    const model = new InputModel();
    model.pressFire('touch');
    model.drain();
    model.setEnabled(false);
    model.setEnabled(true);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);

    model.pressFire('touch');
    model.drain();
    model.setEnabled(false);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    model.setEnabled(true);
    expect(fires(model.drain())).toEqual([]);
  });

  it('重新啟用後、drain 前再次按下開火：先送舊 release，再送新 press，不會卡住或幻影 hold', () => {
    const model = new InputModel();
    model.pressFire('mouse');
    model.drain();
    model.setEnabled(false);
    model.setEnabled(true);
    model.pressFire('mouse');
    expect(fires(model.drain())).toEqual([
      { type: 'player.fire', trigger: 'release' },
      { type: 'player.fire', trigger: 'press' }
    ]);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);
    model.releaseFire('mouse');
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(model.drain())).toEqual([]);

    // 重新啟用後快速點一下（press + release）
    model.pressFire('mouse');
    model.drain();
    model.setEnabled(false);
    model.setEnabled(true);
    model.pressFire('mouse');
    model.releaseFire('mouse');
    expect(fires(model.drain())).toEqual([
      { type: 'player.fire', trigger: 'release' },
      { type: 'player.fire', trigger: 'press' },
      { type: 'player.fire', trigger: 'release' }
    ]);
    expect(fires(model.drain())).toEqual([]);
  });

  it('停用期間放開扳機不會重複或遺失 release；未按住時停用不會憑空送 release', () => {
    const model = new InputModel();
    model.pressFire('mouse');
    model.drain();
    model.setEnabled(false);
    model.releaseFire('mouse');
    model.setEnabled(true);
    expect(fires(model.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(model.drain())).toEqual([]);

    model.setEnabled(false);
    model.setEnabled(true);
    expect(fires(model.drain())).toEqual([]);
  });
});

describe('createPlayerInput：S-004 桌面與觸控輸入控制', () => {
  function setup(locale?: 'zh-TW' | 'en') {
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
    const layer = doc.body.find((el) => el.dataset.inputTouchControls === 'true');
    const fireBtn = doc.body.find((el) => el.dataset.inputFire === 'true');
    const jumpBtn = doc.body.find((el) => el.dataset.inputControl === 'jump');
    const reloadBtn = doc.body.find((el) => el.dataset.inputControl === 'reload');
    const switchBtn = doc.body.find((el) => el.dataset.inputControl === 'switch-weapon');
    const sprintBtn = doc.body.find((el) => el.dataset.inputControl === 'sprint');
    return { doc, surface, input, layer, fireBtn, jumpBtn, reloadBtn, switchBtn, sprintBtn };
  }

  it('桌面滑鼠左鍵支援 press / hold / release（含 Pointer Lock），右鍵不開火', () => {
    const { doc, surface, input } = setup();
    input.drain();

    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);

    surface.dispatch('pointerup', { pointerType: 'mouse', button: 0, pointerId: 1 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);

    doc.pointerLockElement = surface;
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 2, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    surface.dispatch('pointerup', { pointerType: 'mouse', button: 0, pointerId: 2 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);

    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 2, pointerId: 3, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([]);

    input.detach();
  });

  it('桌面 blur 與 visibilitychange 會釋放按住的連發開火，避免卡住', () => {
    const { doc, surface, input } = setup();
    input.drain();
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    input.drain();
    doc.defaultView.dispatch('blur');
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(input.drain())).toEqual([]);

    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 2, clientX: 50, clientY: 50 });
    input.drain();
    doc.visibilityState = 'hidden';
    doc.dispatch('visibilitychange');
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    input.detach();
  });

  it('桌面 Space 跳躍、Shift 衝刺、R 換彈、1/2/Q/滾輪切槍（原地也送出 jump/sprint）', () => {
    const { doc, surface, input } = setup();
    input.drain(); // 消耗初始 (0, 0)

    // Space 跳躍，不再觸發開火，repeat 不重複
    const evJump = doc.defaultView.dispatch('keydown', { code: 'Space', repeat: false });
    expect(evJump.defaultPrevented).toBe(true);
    const afterJump = input.drain();
    expect(fires(afterJump)).toEqual([]);
    expect(moves(afterJump)).toEqual([{ type: 'player.move', x: 0, y: 0, jump: true }]);

    doc.defaultView.dispatch('keydown', { code: 'Space', repeat: true });
    expect(moves(input.drain())).toEqual([]);

    // Shift 衝刺（原地也能送出 sprint: true / false）
    doc.defaultView.dispatch('keydown', { code: 'ShiftLeft' });
    expect(moves(input.drain())).toEqual([{ type: 'player.move', x: 0, y: 0, sprint: true }]);
    doc.defaultView.dispatch('keyup', { code: 'ShiftLeft' });
    expect(moves(input.drain())).toEqual([{ type: 'player.move', x: 0, y: 0, sprint: false }]);

    // R 換彈
    doc.defaultView.dispatch('keydown', { code: 'KeyR', repeat: false });
    expect(reloads(input.drain())).toEqual([{ type: 'player.reload' }]);

    // 1 / 2 切槍
    doc.defaultView.dispatch('keydown', { code: 'Digit2', repeat: false });
    expect(switches(input.drain())).toEqual([{ type: 'player.switchWeapon', weaponId: 'assault_rifle' }]);
    doc.defaultView.dispatch('keydown', { code: 'Digit1', repeat: false });
    expect(switches(input.drain())).toEqual([{ type: 'player.switchWeapon', weaponId: 'tactical_pistol' }]);

    // Q 循環切槍
    doc.defaultView.dispatch('keydown', { code: 'KeyQ', repeat: false });
    expect(switches(input.drain())).toEqual([{ type: 'player.switchWeapon', weaponId: 'assault_rifle' }]);

    // 滾輪切槍
    surface.dispatch('wheel', { deltaY: -100 });
    expect(switches(input.drain())).toEqual([{ type: 'player.switchWeapon', weaponId: 'tactical_pistol' }]);
    surface.dispatch('wheel', { deltaY: 120 });
    expect(switches(input.drain())).toEqual([{ type: 'player.switchWeapon', weaponId: 'assault_rifle' }]);

    input.detach();
  });

  it('觸控戰鬥按鈕依語系套用文案，並具安全區與 >= 48px 熱區', () => {
    const zh = setup('zh-TW');
    expect(zh.fireBtn?.textContent).toBe('開火');
    expect(zh.jumpBtn?.textContent).toBe('跳躍');
    expect(zh.reloadBtn?.textContent).toBe('換彈');
    expect(zh.switchBtn?.textContent).toBe('切槍');
    expect(zh.sprintBtn?.textContent).toBe('衝刺');
    expect(zh.fireBtn?.style.minWidth).toBe('56px');
    expect(zh.jumpBtn?.style.minWidth).toBe('48px');
    expect(zh.fireBtn?.style.right).toContain('safe-area-inset-right');
    zh.input.detach();

    const en = setup('en');
    expect(en.fireBtn?.textContent).toBe('Fire');
    expect(en.jumpBtn?.textContent).toBe('Jump');
    expect(en.reloadBtn?.textContent).toBe('Reload');
    expect(en.switchBtn?.textContent).toBe('Switch Weapon');
    expect(en.sprintBtn?.textContent).toBe('Sprint');
    en.input.detach();
  });

  it('按觸控開火／跳躍／換彈／切槍／衝刺鈕皆正確發出指令，不觸發轉視角且不干擾左搖桿', () => {
    const { surface, input, fireBtn, jumpBtn, reloadBtn, switchBtn, sprintBtn } = setup();
    input.drain();

    // 左側搖桿啟動並往前推
    surface.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 80, clientY: 500 });
    surface.dispatch('pointermove', { pointerType: 'touch', pointerId: 10, clientX: 80, clientY: 444 });
    input.drain();

    // 按住右下角開火鈕並微幅移動手指 → press / hold / release，不觸發轉視角
    fireBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 20, clientX: 350, clientY: 740 });
    expect(fireBtn!.dataset.pressed).toBe('true');
    fireBtn!.dispatch('pointermove', { pointerType: 'touch', pointerId: 20, clientX: 365, clientY: 730 });
    const cmds1 = input.drain();
    expect(fires(cmds1)).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    expect(looks(cmds1)).toEqual([]);
    expect(moves(cmds1)).toEqual([{ type: 'player.move', x: 0, y: 1 }]);

    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);

    fireBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 20 });
    expect(fireBtn!.dataset.pressed).toBeUndefined();
    const cmds2 = input.drain();
    expect(fires(cmds2)).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(moves(cmds2)).toEqual([{ type: 'player.move', x: 0, y: 1 }]);

    // 跳躍、換彈、切槍、衝刺鈕（均不觸發 look）
    jumpBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 21 });
    jumpBtn!.dispatch('pointermove', { pointerType: 'touch', pointerId: 21, clientX: 360, clientY: 600 });
    jumpBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 21 });
    reloadBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 22 });
    reloadBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 22 });
    switchBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 23 });
    switchBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 23 });
    sprintBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 24 });
    sprintBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 24 });

    const cmds3 = input.drain();
    expect(looks(cmds3)).toEqual([]);
    expect(moves(cmds3)).toEqual([{ type: 'player.move', x: 0, y: 1, sprint: true, jump: true }]);
    expect(reloads(cmds3)).toEqual([{ type: 'player.reload' }]);
    expect(switches(cmds3)).toEqual([{ type: 'player.switchWeapon', weaponId: 'assault_rifle' }]);
    expect(sprintBtn!.getAttribute('aria-pressed')).toBe('true');

    // 再按一次衝刺鈕關閉衝刺
    sprintBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 25 });
    sprintBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 25 });
    expect(sprintBtn!.getAttribute('aria-pressed')).toBe('false');
    expect(moves(input.drain())).toEqual([{ type: 'player.move', x: 0, y: 1, sprint: false }]);

    input.detach();
  });

  it('setEnabled(false) 會隱藏整個觸控戰鬥按鈕層（不殘留在選單），detach 會移除並清理監聽', () => {
    const { doc, surface, input, layer, fireBtn } = setup();
    expect(layer!.style.display).toBe('block');

    input.setEnabled(false);
    expect(layer!.style.display).toBe('none');
    expect(layer!.getAttribute('aria-hidden')).toBe('true');
    expect(fireBtn!.disabled).toBe(true);
    fireBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 30 });
    expect(fires(input.drain())).toEqual([]);

    input.setEnabled(true);
    expect(layer!.style.display).toBe('block');
    expect(fireBtn!.disabled).toBe(false);

    input.detach();
    expect(doc.body.find((el) => el.dataset.inputTouchControls === 'true')).toBeNull();
    expect(doc.body.find((el) => el.dataset.inputFire === 'true')).toBeNull();
    expect(surface.listenerCount()).toBe(0);
    expect(doc.defaultView.listenerCount()).toBe(0);
  });

  it('桌面按住左鍵連發時 setEnabled(false)→(true)，重新啟用後 drain 送出 release，之後 pointerup 不重複', () => {
    const { surface, input } = setup();
    input.drain();
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);

    input.setEnabled(false);
    input.setEnabled(true);
    surface.dispatch('pointerup', { pointerType: 'mouse', button: 0, pointerId: 1 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(input.drain())).toEqual([]);
    input.detach();
  });

  it('觸控按住開火鈕時停用再啟用，重新啟用後 drain 送出 release', () => {
    const { input, fireBtn } = setup();
    input.drain();
    fireBtn!.dispatch('pointerdown', { pointerType: 'touch', pointerId: 40 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'press' }]);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'hold' }]);

    input.setEnabled(false);
    fireBtn!.dispatch('pointerup', { pointerType: 'touch', pointerId: 40 });
    input.setEnabled(true);
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(input.drain())).toEqual([]);
    input.detach();
  });

  it('重新啟用後立即再次按左鍵：先 release 再 press，放開後送 release', () => {
    const { surface, input } = setup();
    input.drain();
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    input.drain();
    input.setEnabled(false);
    input.setEnabled(true);
    surface.dispatch('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 2, clientX: 50, clientY: 50 });
    expect(fires(input.drain())).toEqual([
      { type: 'player.fire', trigger: 'release' },
      { type: 'player.fire', trigger: 'press' }
    ]);
    surface.dispatch('pointerup', { pointerType: 'mouse', button: 0, pointerId: 2 });
    expect(fires(input.drain())).toEqual([{ type: 'player.fire', trigger: 'release' }]);
    expect(fires(input.drain())).toEqual([]);
    input.detach();
  });
});
