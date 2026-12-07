import type { Editor } from '@tiptap/core';
import { desktop } from '../desktop.js';
import { saveBlob } from '../downloads/save.js';
import { docToMarkdown } from './markdown-serialize.js';
import { t } from '../i18n.js';

// Download the open note as Markdown or PDF. Everything is built locally
// from the editor state; nothing waits for the network.

export const exportFileName = (title: string, ext: string) => {
  const stem =
    title
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || t('Untitled note');
  return `${stem}.${ext}`;
};

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const printStyles = `
@page { margin: 18mm 16mm; }
* { box-sizing: border-box; }
html { color: #1d1d1f; background: #fff; }
body {
  margin: 0;
  font: 11pt/1.55 -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.1em 0 0.4em; break-after: avoid; }
h1 { font-size: 20pt; } h2 { font-size: 15pt; } h3 { font-size: 12.5pt; } h4 { font-size: 11.5pt; } h5, h6 { font-size: 11pt; }
body > :first-child { margin-top: 0; }
p { margin: 0 0 0.35em; }
p:empty::before { content: "\\00a0"; }
a { color: #0a63c9; text-decoration: none; }
hr { border: 0; border-top: 1px solid #d2d2d7; margin: 1em 0; }
ul, ol { margin: 0.2em 0 0.5em; padding-left: 1.5em; }
ul[data-dashed] { list-style: none; }
ul[data-dashed] > li::before { content: "–"; margin-left: -1.1em; position: absolute; }
ul[data-dashed] > li { position: relative; }
ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
ul[data-type="taskList"] li { display: flex; gap: 0.5em; align-items: baseline; }
ul[data-type="taskList"] li > label { flex: none; }
ul[data-type="taskList"] li[data-checked="true"] > div { color: #86868b; text-decoration: line-through; }
blockquote { margin: 0.5em 0; padding-left: 0.9em; border-left: 3px solid #d2d2d7; color: #515154; }
code, pre, [data-mono] { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 9.5pt; }
code { background: #f2f2f4; border-radius: 4px; padding: 0.05em 0.3em; }
pre { background: #f5f5f7; border-radius: 8px; padding: 0.8em 1em; white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; margin: 0.6em 0; width: 100%; break-inside: avoid; }
th, td { border: 1px solid #d2d2d7; padding: 0.35em 0.6em; text-align: left; vertical-align: top; }
th { background: #f5f5f7; }
th p, td p { margin: 0; }
img { max-width: 100%; }
[data-attachment-id]::before { content: "📎 "; }
`;

export const noteHtmlDocument = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${escape(
    title || t('Untitled note'),
  )}</title><style>${printStyles}</style></head><body>${body}</body></html>`;

// A copy command run from the click itself: browsers, the desktop app and
// Android's WebView all allow it, without the clipboard permission the async
// API needs there.
function copyCommand(text: string, html: string) {
  let copied = false;
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData('text/html', html);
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
}

/**
 * Copies the whole note: Markdown as plain text, so code blocks and lists
 * survive a plain paste, and the editor's HTML for rich text targets. Call it
 * straight from the click.
 */
export async function copyNote(editor: Editor) {
  const text = docToMarkdown(editor.state.doc);
  const html = editor.getHTML();
  if (desktop?.copy) return desktop.copy({ text, html });
  if (copyCommand(text, html)) return;
  const clipboard = navigator.clipboard;
  if (typeof ClipboardItem !== 'undefined' && clipboard?.write) {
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
}

/** Returns the saved path on desktop, undefined when the browser handles it. */
export function downloadMarkdown(editor: Editor, title: string) {
  const markdown = docToMarkdown(editor.state.doc);
  return saveBlob(
    exportFileName(title, 'md'),
    new Blob([markdown.endsWith('\n') ? markdown : `${markdown}\n`], {
      type: 'text/markdown;charset=utf-8',
    }),
  );
}

export async function downloadPdf(editor: Editor, title: string) {
  const html = noteHtmlDocument(title, editor.getHTML());
  if (desktop?.printPdf && desktop.saveDownload) {
    const bytes = await desktop.printPdf(html);
    return saveBlob(
      exportFileName(title, 'pdf'),
      new Blob([bytes], { type: 'application/pdf' }),
    );
  }
  // Browsers cannot write a PDF themselves: print a detached copy of the
  // note so the system dialog offers "Save as PDF" without the app chrome.
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText =
    'position:fixed;inline-size:0;block-size:0;border:0;opacity:0;pointer-events:none';
  frame.srcdoc = html;
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    document.body.append(frame);
  });
  const view = frame.contentWindow;
  const cleanup = () => frame.remove();
  if (!view) return cleanup();
  view.addEventListener('afterprint', () => setTimeout(cleanup, 0), {
    once: true,
  });
  view.focus();
  view.print();
  // Some browsers never fire afterprint; drop the frame eventually anyway.
  setTimeout(cleanup, 60_000);
  return undefined;
}
