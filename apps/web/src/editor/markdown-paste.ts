import { DOMParser, Slice } from '@tiptap/pm/model';
import type { EditorProps } from '@tiptap/pm/view';
import { Marked, Renderer, type Tokens } from 'marked';

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

class NoteMarkdownRenderer extends Renderer {
  override html(token: Tokens.HTML | Tokens.Tag) {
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
    if (!list.items.some((item) => item.task)) return super.list(list);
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
]);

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
