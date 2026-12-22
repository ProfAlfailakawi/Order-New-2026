// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppNotice } from '../lib/appNotice';

/* رسالة المتجر بدل نافذة المتصفح: النص نفسه، واحدة بعد الثانية، ولا تضيع رسالة على متصفح قديم. */
describe('app notice', () => {
  const native = vi.fn();
  beforeEach(() => {
    document.body.innerHTML = '';
    native.mockReset();
    window.alert = native;
    const proto = HTMLDialogElement.prototype as any;
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  });

  it('shows the same words and closes', () => {
    installAppNotice(window);
    window.alert('ما ضبطت وياي الحين\nجرّب مرة ثانية.');
    expect(document.querySelector('.app-notice p')?.textContent).toBe('ما ضبطت وياي الحين\nجرّب مرة ثانية.');
    expect(native).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('.app-notice button')!.click();
    expect(document.querySelector('.app-notice')).toBeNull();
  });

  it('queues two messages, one at a time', () => {
    installAppNotice(window);
    window.alert('الأولى');
    window.alert('الثانية');
    expect([...document.querySelectorAll('.app-notice p')].map((p) => p.textContent)).toEqual(['الأولى']);
    document.querySelector<HTMLButtonElement>('.app-notice button')!.click();
    expect(document.querySelector('.app-notice p')?.textContent).toBe('الثانية');
  });

  it('never treats the words as HTML', () => {
    installAppNotice(window);
    window.alert('<img src=x onerror=1>');
    expect(document.querySelector('.app-notice img')).toBeNull();
  });

  it('falls back to the browser box when <dialog> is missing', () => {
    delete (HTMLDialogElement.prototype as any).showModal;
    installAppNotice(window);
    window.alert('مرحبا');
    expect(native).toHaveBeenCalledWith('مرحبا');
  });
});
