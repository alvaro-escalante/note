import { copyToClipboard } from '../../../platform/clipboard.js';
import { t } from '../../../shared/i18n/i18n.js';

const icon = (shape: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
const clipboard = icon(
  '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>',
);
const check = icon('<path d="m5 12 4 4L19 6"/>');
const RESET_MS = 1500;

/**
 * The DOM of a copyable item: its text, styled like inline code, then a
 * clipboard button. Clicking it copies the text and shows a green tick for
 * a moment.
 */
export const createCopyableView = () => {
  const dom = document.createElement('span');
  dom.className = 'copyable';
  const contentDOM = document.createElement('span');
  contentDOM.className = 'copyable-text';
  contentDOM.spellcheck = false;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copyable-copy';
  button.contentEditable = 'false';
  button.title = t('Copy');
  button.setAttribute('aria-label', t('Copy'));
  button.innerHTML = clipboard;
  dom.append(contentDOM, button);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    button.innerHTML = clipboard;
    button.removeAttribute('data-copied');
  };
  // Keeps the editor's selection and focus.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    clearTimeout(timer);
    void copyToClipboard(contentDOM.textContent ?? '').then(
      () => {
        button.innerHTML = check;
        button.setAttribute('data-copied', '');
        timer = setTimeout(reset, RESET_MS);
      },
      () => {
        button.title = t('Clipboard unavailable');
      },
    );
  });
  return {
    dom,
    contentDOM,
    destroy: () => clearTimeout(timer),
  };
};
