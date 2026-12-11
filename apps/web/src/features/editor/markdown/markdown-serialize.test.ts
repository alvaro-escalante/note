import { Editor, type JSONContent } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachmentExtension } from '../../attachments/index.js';
import { extensions } from '../extensions.js';
import { markdownToDoc } from './markdown-paste.js';
import { docToMarkdown, selectionToText } from './markdown-serialize.js';

const mounted: Editor[] = [];

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  for (const editor of mounted.splice(0)) editor.destroy();
  vi.unstubAllGlobals();
});

const mount = (content: JSONContent | string) => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [...extensions(() => false), attachmentExtension()],
    content,
    editorProps: { handleScrollToSelection: () => true },
  });
  mounted.push(editor);
  return editor;
};

const text = (value: string, marks?: string[]) => ({
  type: 'text',
  text: value,
  ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: JSONContent[]) => ({ type: 'paragraph', content });
const item = (value: string) => ({
  type: 'listItem',
  content: [p(text(value))],
});

const rich: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [text('Team')] },
    p(
      text('Bold', ['bold']),
      text(' and '),
      text('under', ['underline']),
      text(' a*b_c '),
      text('x()', ['code']),
      { type: 'hardBreak' },
      text('# not a heading'),
    ),
    {
      type: 'bulletList',
      content: [item('Electronics.'), item('Automation.')],
    },
    {
      type: 'bulletList',
      attrs: { dashed: true },
      content: [item('Dashed')],
    },
    {
      type: 'orderedList',
      attrs: { start: 3 },
      content: [item('Three'), item('Four')],
    },
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [p(text('Done'))],
        },
        {
          type: 'taskItem',
          attrs: { checked: false },
          content: [p(text('Next'))],
        },
      ],
    },
    { type: 'blockquote', content: [p(text('Quoted'))] },
    {
      type: 'codeBlock',
      attrs: { language: 'js' },
      content: [text('const x = 1;')],
    },
    { type: 'horizontalRule' },
    {
      type: 'paragraph',
      attrs: { monostyled: true },
      content: [text('mono <b>'), { type: 'hardBreak' }, text('line')],
    },
    p(
      text('See '),
      { type: 'noteLink', attrs: { noteId: 'n-1', label: 'Other' } },
      text(' and '),
      {
        type: 'text',
        text: 'docs',
        marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }],
      },
      text(' '),
      {
        type: 'attachment',
        attrs: {
          attachmentId: 'f-1',
          originalName: 'plan.pdf',
          mime: 'application/pdf',
          size: 42,
        },
      },
    ),
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', content: [p(text('Name'))] },
            { type: 'tableHeader', content: [p(text('Value'))] },
          ],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [p(text('A|B'))] },
            { type: 'tableCell', content: [p(text('B'))] },
          ],
        },
      ],
    },
  ],
};

it('writes readable Markdown with tight lists', () => {
  const markdown = docToMarkdown(mount(rich).state.doc);
  expect(markdown).toContain(
    '# Team\n\n**Bold** and <u>under</u> a\\*b_c `x()`\\\n\\# not a heading',
  );
  expect(markdown).toContain('- Electronics.\n- Automation.');
  expect(markdown).toContain('+ Dashed');
  expect(markdown).toContain('3. Three\n4. Four');
  expect(markdown).toContain('- [x] Done\n- [ ] Next');
  expect(markdown).toContain('> Quoted');
  expect(markdown).toContain('```js\nconst x = 1;\n```');
  expect(markdown).toContain('<p data-mono>mono &lt;b&gt;<br>line</p>');
  expect(markdown).toContain('[Other](/app/note/n-1)');
  expect(markdown).toContain('[docs](https://example.com/)');
  expect(markdown).toContain('| A\\|B | B |');
  expect(markdown).not.toMatch(/\n{3,}/);
});

it('reads its own Markdown back into the same document', () => {
  const editor = mount(rich);
  const markdown = docToMarkdown(editor.state.doc);
  const doc = markdownToDoc(markdown, editor.schema, document);
  expect(doc.toJSON()).toEqual(editor.state.doc.toJSON());
});

it('reads "-" lines as bullets and "+" lines as a dashed list', () => {
  const editor = mount({ type: 'doc', content: [{ type: 'paragraph' }] });
  const read = (markdown: string) =>
    markdownToDoc(markdown, editor.schema, document).firstChild;
  for (const marker of ['-', '*']) {
    const list = read(`${marker} One\n${marker} Two`);
    expect(list?.type.name).toBe('bulletList');
    expect(list?.attrs.dashed).toBe(false);
  }
  expect(read('+ One\n+ Two')?.attrs.dashed).toBe(true);
});

it('keeps a resized image width through Markdown', () => {
  const editor = mount({ type: 'doc', content: [{ type: 'paragraph' }] });
  const attachment = {
    type: 'attachment',
    attrs: {
      attachmentId: 'a',
      originalName: 'a.png',
      mime: 'image/png',
      size: 1,
      width: 40,
    },
  };
  editor.commands.setContent({
    type: 'doc',
    content: [{ type: 'paragraph', content: [attachment] }],
  });
  const markdown = docToMarkdown(editor.state.doc);
  expect(markdown).toContain('data-width="40"');
  const doc = markdownToDoc(markdown, editor.schema, document);
  expect(doc.firstChild?.firstChild?.attrs.width).toBe(40);
});

it('keeps heading levels 4 to 6 through Markdown', () => {
  const editor = mount({ type: 'doc', content: [{ type: 'paragraph' }] });
  const source = '# Title\n\n#### Four\n\n##### Five\n\n###### Six';
  const doc = markdownToDoc(source, editor.schema, document);
  const levels = doc.content.content.map((node) => node.attrs.level);
  expect(levels).toEqual([1, 4, 5, 6]);
  editor.commands.setContent(doc.toJSON());
  expect(docToMarkdown(editor.state.doc)).toBe(source);
});

it('copies list items without blank lines between them', () => {
  const editor = mount(rich);
  const { doc } = editor.state;
  const start = doc.child(0).nodeSize + doc.child(1).nodeSize;
  const end = start + doc.child(2).nodeSize;
  editor.commands.setTextSelection({ from: start + 3, to: end - 3 });
  expect(selectionToText(editor.state.selection)).toBe(
    '- Electronics.\n- Automation.',
  );
});

it('copies text within one line as the visible text', () => {
  const editor = mount(rich);
  const from = editor.state.doc.child(0).nodeSize + 1;
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, from, from + 16),
    ),
  );
  expect(selectionToText(editor.state.selection)).toBe('Bold and under a');
});

it('copies two paragraphs of one list item without the list marker', () => {
  const editor = mount({
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [p(text('One')), p(text('Two'))] },
        ],
      },
    ],
  });
  editor.commands.setTextSelection({ from: 3, to: 12 });
  expect(selectionToText(editor.state.selection)).toBe('One\n\nTwo');
});
