import { DOMParser, Slice, type Node, type Schema } from '@tiptap/pm/model';
import type { EditorProps } from '@tiptap/pm/view';
import { Marked, Renderer, type Tokens } from 'marked';

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Raw HTML stays literal text, except the few tags the Markdown source view
// writes for formatting Markdown has no syntax for (markdown-serialize.ts).
// The output only ever reaches an inert template and the schema's parser.
const allowedInline =
  /^(?:<\/?u>|<br\s*\/?>|<\/span>|<span data-attachment-id="[^"<>]*"(?: data-[a-z]+="[^"<>]*")*>)$/i;
const allowedBlock = /^<p data-mono>[\s\S]*<\/p>\s*$/i;

class NoteMarkdownRenderer extends Renderer {
  override html(token: Tokens.HTML | Tokens.Tag) {
    const raw = token.raw.trim();
    if (/^<!--[\s\S]*-->$/.test(raw)) return '';
    if (
      ('block' in token && token.block ? allowedBlock : allowedInline).test(raw)
    )
      return token.raw;
    return escape(token.raw);
  }

  override heading(token: Tokens.Heading) {
    return super.heading({ ...token, depth: Math.min(token.depth, 3) });
  }

  override code({ lang, text }: Tokens.Code) {
    const language = lang?.trim().split(/\s+/)[0] ?? '';
    return `<pre data-language="${escape(language)}"><code>${escape(text)}</code></pre>`;
  }

  override link(token: Tokens.Link) {
    const note = /^\/app\/note\/([^/?#]+)$/.exec(token.href);
    if (note) {
      let id = note[1]!;
      try {
        id = decodeURIComponent(id);
      } catch {
        // Keep the id as written.
      }
      return `<a data-note-id="${escape(id)}">${this.parser.parseInline(token.tokens)}</a>`;
    }
    return isWebAddress(token.href)
      ? `<a href="${escape(token.href)}">${this.parser.parseInline(token.tokens)}</a>`
      : this.parser.parseInline(token.tokens);
  }

  override image({ href, text }: Tokens.Image) {
    const label = escape(text || href);
    return isWebAddress(href)
      ? `<a href="${escape(href)}">${label}</a>`
      : label;
  }

  override list(list: Tokens.List) {
    if (!list.items.some((item) => item.task)) {
      const html = super.list(list);
      // A "-" marker is the dashed list, as when typing "- ".
      return !list.ordered && list.items[0]?.raw.trimStart().startsWith('-')
        ? html.replace(/^<ul>/, '<ul data-dashed>')
        : html;
    }
    let output = '';
    for (let start = 0; start < list.items.length;) {
      const task = list.items[start]?.task;
      let end = start + 1;
      while (end < list.items.length && list.items[end]?.task === task) end++;
      const items = list.items.slice(start, end);
      output += task
        ? `<ul data-type="taskList">${items
            .map(({ checked, tokens }) => {
              const content = this.parser.parse(tokens);
              return `<li data-type="taskItem" data-checked="${Boolean(checked)}">${content}</li>`;
            })
            .join('')}</ul>`
        : super.list({
            ...list,
            start: list.start === '' ? '' : list.start + start,
            items,
          });
      start = end;
    }
    return output;
  }

  override checkbox() {
    // Notex renders its own checkbox from the task item's checked attribute.
    return '';
  }
}

const isWebAddress = (href: string) =>
  /^(https?:\/\/|mailto:|tel:)/i.test(href);
const markdown = new Marked().options({ renderer: new NoteMarkdownRenderer() });
const syntax = new Set([
  'heading',
  'blockquote',
  'list',
  'table',
  'hr',
  'strong',
  'em',
  'codespan',
  'del',
  'image',
  'escape',
]);

export function markdownToDoc(
  text: string,
  schema: Schema,
  document: Document,
): Node {
  const template = document.createElement('template');
  template.innerHTML = markdown.parse(text, { async: false });
  return DOMParser.fromSchema(schema).parse(template.content);
}

export const pasteMarkdown: NonNullable<EditorProps['handlePaste']> = (
  view,
  event,
) => {
  const clipboard = event.clipboardData;
  if (
    !view.editable ||
    !clipboard ||
    clipboard.files?.length ||
    clipboard.getData('text/html') ||
    view.state.selection.$from.parent.type.spec.code
  )
    return false;
  const text = clipboard.getData('text/plain');
  if (!text || text.length > 200_000) return false;
  const tokens = markdown.lexer(text);
  let detected = false;
  markdown.walkTokens(tokens, (token) => {
    if (
      syntax.has(token.type) ||
      (token.type === 'code' && token.codeBlockStyle !== 'indented') ||
      (token.type === 'link' &&
        (token.raw.startsWith('[') || token.raw.startsWith('<')))
    )
      detected = true;
  });
  if (!detected) return false;

  const document = view.dom.ownerDocument;
  const template = document.createElement('template');
  template.innerHTML = markdown.parser(tokens);
  const { schema, tr } = view.state;
  const doc = DOMParser.fromSchema(schema).parse(template.content);
  if (!doc.textContent && !template.content.firstElementChild) return false;
  const inline =
    doc.childCount === 1 && doc.firstChild?.type === schema.nodes.paragraph;
  const slice = inline
    ? Slice.maxOpen(doc.content)
    : new Slice(doc.content, 0, 0);
  tr.replaceSelection(slice);
  if (!tr.docChanged) return false;
  view.dispatch(
    tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView(),
  );
  return true;
};
