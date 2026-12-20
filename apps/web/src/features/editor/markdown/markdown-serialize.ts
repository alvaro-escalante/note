import type { Fragment, Mark, Node as PMNode } from '@tiptap/pm/model';
import type { Selection } from '@tiptap/pm/state';

// Notex documents as Markdown, for the clipboard and the source view.
// Formatting Markdown cannot express (underline, monostyled paragraphs,
// attachments) uses the small HTML subset markdown-paste.ts accepts back,
// so an edit in the source view keeps it.

const attr = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');

const html = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const escapeText = (text: string) =>
  text
    .replace(/[\\`*[\]~]/g, '\\$&')
    // Underscores only emphasise at word edges.
    .replace(/(^|\W)_|_(?=\W|$)/g, (match) => match.replace('_', '\\_'))
    .replace(/<(?=[a-zA-Z/!?])/g, '&lt;')
    .replace(/&(?=#?[a-zA-Z0-9]+;)/g, '&amp;');

// Line starts Markdown would read as block syntax.
const escapeLineStart = (line: string) =>
  line
    .replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|[-=]+\s*$)/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');

const fenceFor = (text: string, min: number) =>
  '`'.repeat(
    Math.max(min, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)),
  );

const order = ['link', 'bold', 'italic', 'strike', 'underline'];
const markdownMarks: Record<string, [string, string]> = {
  bold: ['**', '**'],
  italic: ['_', '_'],
  strike: ['~~', '~~'],
  underline: ['<u>', '</u>'],
};
const htmlMarks: Record<string, [string, string]> = {
  bold: ['<strong>', '</strong>'],
  italic: ['<em>', '</em>'],
  strike: ['<s>', '</s>'],
  underline: ['<u>', '</u>'],
};

type Piece = { node: PMNode; text?: string; marks: readonly Mark[] };

// Inline code, and a copyable item (inline code with a copy button).
const isCodeMark = (mark: { type: { name: string } }) =>
  mark.type.name === 'code' || mark.type.name === 'copyable';

// Splits whitespace at the edges of a formatted run out of its delimiters:
// Markdown does not read `**bold **` as bold.
const pieces = (node: PMNode) => {
  const children: PMNode[] = [];
  node.forEach((child) => children.push(child));
  const out: Piece[] = [];
  children.forEach((child, index) => {
    const marks = child.marks.filter((mark) => !isCodeMark(mark));
    if (!child.isText || child.marks.some(isCodeMark)) {
      out.push({ node: child, marks });
      return;
    }
    const text = child.text ?? '';
    const [, lead = '', core = '', trail = ''] =
      /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
    const keep = (other: PMNode | undefined) =>
      marks.filter(
        (mark) =>
          mark.type.name === 'link' || !!other?.marks.some((m) => m.eq(mark)),
      );
    if (lead)
      out.push({ node: child, text: lead, marks: keep(children[index - 1]) });
    if (core) out.push({ node: child, text: core, marks });
    if (trail)
      out.push({ node: child, text: trail, marks: keep(children[index + 1]) });
  });
  return out;
};

const inline = (node: PMNode, asHTML = false): string => {
  const delimiters = asHTML ? htmlMarks : markdownMarks;
  let out = '';
  const open: Mark[] = [];
  const close = (keep: number) => {
    while (open.length > keep) {
      const mark = open.pop()!;
      if (mark.type.name !== 'link')
        out += delimiters[mark.type.name]?.[1] ?? '';
      else if (asHTML) out += '</a>';
      else
        out += `](${String(mark.attrs.href ?? '').replace(/[()\s<>]/g, encodeURIComponent)})`;
    }
  };
  for (const { node: child, text, marks: unsorted } of pieces(node)) {
    const marks = [...unsorted].sort(
      (a, b) => order.indexOf(a.type.name) - order.indexOf(b.type.name),
    );
    let keep = 0;
    while (keep < open.length && marks[keep] && open[keep]!.eq(marks[keep]!))
      keep++;
    close(keep);
    for (const mark of marks.slice(keep)) {
      if (mark.type.name !== 'link')
        out += delimiters[mark.type.name]?.[0] ?? '';
      else out += asHTML ? `<a href="${attr(mark.attrs.href)}">` : '[';
      open.push(mark);
    }
    if (child.isText) {
      const value = text ?? child.text ?? '';
      if (child.marks.some(isCodeMark)) {
        if (asHTML) out += `<code>${html(value)}</code>`;
        else {
          const fence = fenceFor(value, 1);
          const pad = /^`|`$/.test(value) ? ' ' : '';
          out += `${fence}${pad}${value}${pad}${fence}`;
        }
      } else out += asHTML ? html(value) : escapeText(value);
    } else if (child.type.name === 'hardBreak') out += asHTML ? '<br>' : '\\\n';
    else if (child.type.name === 'noteLink') {
      const label = String(child.attrs.label ?? '');
      const id = encodeURIComponent(String(child.attrs.noteId ?? ''));
      out += asHTML
        ? `<a data-note-id="${attr(child.attrs.noteId)}">${html(label)}</a>`
        : `[${escapeText(label)}](/app/note/${id})`;
    } else if (child.type.name === 'attachment') {
      const width = child.attrs.width
        ? ` data-width="${attr(child.attrs.width)}"`
        : '';
      out += `<span data-attachment-id="${attr(child.attrs.attachmentId)}" data-filename="${attr(child.attrs.originalName)}" data-mime="${attr(child.attrs.mime)}" data-size="${attr(child.attrs.size)}"${width}>${html(String(child.attrs.originalName || 'Attachment'))}</span>`;
    } else
      out += asHTML ? html(child.textContent) : escapeText(child.textContent);
  }
  close(0);
  return out;
};

const paragraph = (node: PMNode) =>
  inline(node).split('\n').map(escapeLineStart).join('\n');

const indent = (text: string, first: string, rest: string) => {
  // Blank lines after the first get no indent.
  const prefix = (line: string, index: number) => {
    if (index === 0) return first;
    return line ? rest : '';
  };
  return text
    .split('\n')
    .map((line, index) => prefix(line, index) + line)
    .join('\n');
};

const listMarker = (list: PMNode, item: PMNode, number: number) => {
  const type = list.type.name;
  if (type === 'orderedList') return `${number}. `;
  if (type === 'taskList') return `- [${item.attrs.checked ? 'x' : ' '}] `;
  return list.attrs.dashed ? '+ ' : '- ';
};

const list = (node: PMNode) => {
  const type = node.type.name;
  const start = Number(node.attrs.start ?? 1);
  let loose = false;
  node.forEach((item) => {
    if (item.childCount > 1 && item.child(1).isTextblock) loose = true;
  });
  const items: string[] = [];
  node.forEach((item, _offset, index) => {
    const marker = listMarker(node, item, start + index);
    const width = type === 'taskList' ? 2 : marker.length;
    items.push(indent(blocks(item.content), marker, ' '.repeat(width)));
  });
  return items.join(loose ? '\n\n' : '\n');
};

const table = (node: PMNode) => {
  const rows: string[][] = [];
  node.forEach((row) => {
    const cells: string[] = [];
    row.forEach((cell) => {
      const parts: string[] = [];
      cell.forEach((child) =>
        parts.push(
          child.isTextblock
            ? inline(child).replace(/\\\n/g, '<br>')
            : escapeText(child.textContent),
        ),
      );
      cells.push(
        parts.join('<br>').replace(/\|/g, '\\|').replace(/\n/g, ' ') || ' ',
      );
    });
    rows.push(cells);
  });
  const width = Math.max(1, ...rows.map((row) => row.length));
  const line = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, index) => cells[index] ?? ' ').join(' | ')} |`;
  const [head = [], ...body] = rows;
  return [line(head), line(Array(width).fill('---')), ...body.map(line)].join(
    '\n',
  );
};

const block = (node: PMNode): string => {
  switch (node.type.name) {
    case 'paragraph':
      return node.attrs.monostyled
        ? `<p data-mono>${inline(node, true)}</p>`
        : paragraph(node);
    case 'heading':
      return `${'#'.repeat(Number(node.attrs.level) || 1)} ${inline(node).replace(/\\\n/g, ' ')}`;
    case 'codeBlock': {
      const fence = fenceFor(node.textContent, 3);
      return `${fence}${node.attrs.language ?? ''}\n${node.textContent}\n${fence}`;
    }
    case 'blockquote':
      return blocks(node.content)
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return list(node);
    case 'horizontalRule':
      return '---';
    case 'table':
      return table(node);
    default:
      if (node.isTextblock) return paragraph(node);
      return node.isLeaf ? escapeText(node.textContent) : blocks(node.content);
  }
};

const blocks = (content: Fragment) => {
  const out: string[] = [];
  let previous: PMNode | undefined;
  content.forEach((node) => {
    // Empty paragraphs have no Markdown form; blank lines already separate.
    if (node.type.name === 'paragraph' && node.childCount === 0) return;
    // Two lists of the same kind in a row would merge into one.
    if (
      previous?.type === node.type &&
      node.type.name.endsWith('List') &&
      previous.attrs.dashed === node.attrs.dashed
    )
      out.push('<!-- -->');
    out.push(block(node));
    previous = node;
  });
  return out.join('\n\n');
};

export const docToMarkdown = (doc: PMNode) => blocks(doc.content);

const containers = new Set([
  'listItem',
  'taskItem',
  'blockquote',
  'tableCell',
  'tableHeader',
]);

// Clipboard plain text: the visible text for a selection within one line,
// Markdown for anything spanning blocks.
export const selectionToText = (selection: Selection) => {
  const { $from, $to } = selection;
  const cells = '$anchorCell' in selection;
  if (!cells && $from.sameParent($to) && $from.parent.isTextblock)
    return $from.doc.textBetween($from.pos, $to.pos, '\n', (leaf) =>
      leaf.type.name === 'hardBreak'
        ? '\n'
        : String(leaf.attrs.label || leaf.attrs.originalName || ''),
    );
  let content = selection.content().content;
  if (!cells) {
    // Drop wrappers both ends share, such as the list item around two of its
    // paragraphs, but keep the list when separate items are selected.
    let depth = 0;
    const shared = $from.sharedDepth($to.pos);
    for (let level = 1; level <= shared; level++)
      if (containers.has($from.node(level).type.name)) depth = level;
    for (let level = 0; level < depth && content.childCount === 1; level++)
      content = content.firstChild!.content;
  }
  return blocks(content);
};
