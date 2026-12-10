import { desktop } from './desktop.js';

// A copy command run from the click itself: browsers, the desktop app and
// Android's WebView all allow it, without the clipboard permission the async
// API needs there.
const copyCommand = (text: string, html?: string) => {
  let copied = false;
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData('text/plain', text);
    if (html) event.clipboardData.setData('text/html', html);
    event.preventDefault();
    // The editor's own copy handler would copy its selection instead.
    event.stopImmediatePropagation();
    copied = true;
  };
  window.addEventListener('copy', onCopy, true);
  try {
    return document.execCommand('copy') && copied;
  } catch {
    return false;
  } finally {
    window.removeEventListener('copy', onCopy, true);
  }
};

/**
 * Copies text (and optional HTML for rich targets). The desktop window grants
 * no clipboard permission, so it copies through the main process there. Call
 * it straight from the click.
 */
export const copyToClipboard = async (text: string, html?: string) => {
  if (desktop?.copy) return desktop.copy({ text, html: html ?? '' });
  if (copyCommand(text, html)) return;
  const clipboard = navigator.clipboard;
  if (html && typeof ClipboardItem !== 'undefined' && clipboard?.write) {
    try {
      await clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return;
    } catch {
      // Some WebViews refuse HTML; plain text still works there.
    }
  }
  await clipboard.writeText(text);
};
