/**
 * رسالة بشكل المتجر بدل نافذة المتصفح الرمادية (alert). النص نفسه والتوقيت نفسه، والشكل فقط يختلف.
 * <dialog> يطلع فوق كل النوافذ، وEsc يغلقه، والتركيز يرجع لمكانه. رسالتان معًا تطلعان واحدة بعد الثانية.
 * لو المتصفح قديم أو الصفحة ما جهزت، ترجع نافذة المتصفح نفسها حتى ما تضيع رسالة.
 */
export function installAppNotice(win: Window = window): void {
  const doc = win.document;
  const native = win.alert.bind(win);
  const queue: string[] = [];
  let open = false;

  const showNext = () => {
    const text = queue.shift();
    if (text === undefined) { open = false; return; }
    open = true;
    const box = doc.createElement('dialog');
    box.className = 'app-notice';
    box.dir = 'rtl';
    box.setAttribute('role', 'alertdialog');
    const body = doc.createElement('p');
    body.id = 'app-notice-text';
    body.textContent = text;
    box.setAttribute('aria-labelledby', body.id);
    const ok = doc.createElement('button');
    ok.type = 'button';
    ok.textContent = 'تمام';
    ok.addEventListener('click', () => box.close());
    box.addEventListener('close', () => { box.remove(); showNext(); }, { once: true });
    box.append(body, ok);
    doc.body.append(box);
    box.showModal();
    ok.focus();
  };

  win.alert = (message?: unknown) => {
    const text = String(message ?? '');
    if (!doc.body || typeof HTMLDialogElement === 'undefined' || typeof HTMLDialogElement.prototype.showModal !== 'function') { native(text); return; }
    queue.push(text);
    if (!open) showNext();
  };
}
