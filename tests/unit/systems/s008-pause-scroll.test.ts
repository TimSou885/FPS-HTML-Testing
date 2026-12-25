import { describe, expect, it } from 'vitest';
import { createLocalSaveStore } from '../../../src/platform';
import { createGameMenu } from '../../../src/ui';
import { FakeDocument, type FakeElement } from './fake-dom';

describe('S-008 QA: pause menu scroll on short viewports', () => {
  it('menu card has bounded max-height and scrollable overflow; backdrop uses safe centering', () => {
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
    const style = container.find((el: FakeElement) => el.dataset.uiStyle === 'game-menu');
    expect(style).not.toBeNull();
    const css = style!.textContent;
    const cardRule = css.slice(css.indexOf('[data-menu-card="true"]{'));
    const cardBody = cardRule.slice(0, cardRule.indexOf('}'));
    expect(cardBody).toContain('max-height:calc(100vh - 32px');
    expect(cardBody).toContain('max-height:calc(100dvh - 32px');
    expect(cardBody).toContain('overflow-y:auto');
    expect(cardBody).toContain('overscroll-behavior:contain');
    expect(cardBody).toContain('-webkit-overflow-scrolling:touch');
    expect(cardBody).toContain('box-sizing:border-box');
    const backdropRule = css.slice(css.indexOf('[data-menu-backdrop="true"]{'));
    const backdropBody = backdropRule.slice(0, backdropRule.indexOf('}'));
    expect(backdropBody).toContain('align-items:safe center');
    expect(backdropBody).toContain('overflow-y:auto');
    menu.dispose();
  });
});
