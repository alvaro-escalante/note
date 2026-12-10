import { Editor, type Content } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extensions } from '../editor/extensions.js';
import {
  defaultSpelling,
  newSpellChecker,
  type SpellChecker,
} from './checker.js';
import {
  bodyJSON,
  misspellingAt,
  SPELL_DEBOUNCE_MS,
  Spelling,
  spellingKey,
} from './extension.js';

// The real dictionaries are covered in spelling.test.ts; here a word is wrong
// if it is in this list.
const typos = new Set(['wrold', 'escrbir', 'recieve', 'teh']);
const backend = {
  check: vi.fn(async (words: string[]) =>
    words.map((word) => !typos.has(word.toLowerCase())),
  ),
  suggest: vi.fn(async () => [{ language: 'en' as const, words: ['world'] }]),
};
let checker: SpellChecker;
const mounted: Editor[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  checker = newSpellChecker(() => backend);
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mount = (content: Content) => {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [...extensions(() => false), Spelling.configure({ checker })],
    content,
    editorProps: { handleScrollToSelection: () => true },
  });
  mounted.push(editor);
  // Park the caret at the very end, in an empty paragraph.
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  return editor;
};
const flagged = (editor: Editor) =>
  spellingKey
    .getState(editor.state)!
    .decorations.find()
    .map((flag) => editor.state.doc.textBetween(flag.from, flag.to));
const settle = () => vi.advanceTimersByTimeAsync(SPELL_DEBOUNCE_MS + 50);
const paragraph = (text: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const doc = (...content: object[]) => ({
  type: 'doc',
  content: [...content, { type: 'paragraph' }],
});

describe('spelling decorations', () => {
  it('flags English and Spanish typos after a pause, turning native spellcheck off', async () => {
    const editor = mount(doc(paragraph('hello wrold, quiero escrbir bien')));
    expect(editor.view.dom.getAttribute('spellcheck')).toBe('false');
    await vi.advanceTimersByTimeAsync(SPELL_DEBOUNCE_MS - 100);
    expect(flagged(editor)).toEqual([]);
    await settle();
    expect(flagged(editor)).toEqual(['wrold', 'escrbir']);
    expect(misspellingAt(editor.state, 9)).toEqual({
      from: 7,
      to: 12,
      word: 'wrold',
    });
  });

  it('never flags the word being typed, only once the caret leaves it, without moving the caret', async () => {
    const editor = mount(doc(paragraph('ok ')));
    editor.commands.setTextSelection(4);
    for (const char of 'teh') editor.commands.insertContent(char);
    const selection = editor.state.selection.toJSON();
    await settle();
    expect(flagged(editor)).toEqual([]);
    expect(editor.state.selection.toJSON()).toEqual(selection);
    editor.commands.insertContent(' ');
    await settle();
    expect(flagged(editor)).toEqual(['teh']);
    expect(editor.state.selection.toJSON()).toEqual({
      type: 'text',
      anchor: 8,
      head: 8,
    });
    // Editing a flagged word removes its underline at once.
    const tr = editor.state.tr.insertText('x', 5);
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 2)));
    expect(flagged(editor)).toEqual([]);
  });

  it('never checks code blocks, inline code, Monostyled text or note links', async () => {
    const editor = mount(
      doc(
        { type: 'codeBlock', content: [{ type: 'text', text: 'teh wrold' }] },
        {
          type: 'paragraph',
          attrs: { monostyled: true },
          content: [{ type: 'text', text: 'teh wrold' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'teh', marks: [{ type: 'code' }] },
            { type: 'text', text: ' see ' },
            { type: 'noteLink', attrs: { noteId: 'x', label: 'wrold' } },
          ],
        },
      ),
    );
    await settle();
    expect(flagged(editor)).toEqual([]);
  });

  it('accepts personal and ignored words, and adds them back when removed', async () => {
    const editor = mount(doc(paragraph('the wrold and teh end')));
    await settle();
    expect(flagged(editor)).toEqual(['wrold', 'teh']);
    checker.configure({ ...defaultSpelling, words: ['Wrold'] });
    expect(flagged(editor)).toEqual(['teh']);
    checker.ignore('teh');
    expect(flagged(editor)).toEqual([]);
    checker.configure(defaultSpelling);
    await settle();
    expect(flagged(editor)).toEqual(['wrold']);
  });

  it('turns off and on for the whole app and for one note', async () => {
    const editor = mount(doc(paragraph('the wrold')));
    await settle();
    expect(flagged(editor)).toEqual(['wrold']);
    checker.configure({ ...defaultSpelling, enabled: false });
    expect(flagged(editor)).toEqual([]);
    checker.configure(defaultSpelling);
    await settle();
    expect(flagged(editor)).toEqual(['wrold']);

    editor.view.dispatch(editor.state.tr.setDocAttribute('spellcheck', false));
    await settle();
    expect(flagged(editor)).toEqual([]);
    expect(bodyJSON(editor.state.doc).attrs).toEqual({ spellcheck: false });
    editor.view.dispatch(editor.state.tr.setDocAttribute('spellcheck', true));
    await settle();
    expect(flagged(editor)).toEqual(['wrold']);
    // Notes that are checked store no attribute at all.
    expect(bodyJSON(editor.state.doc)).not.toHaveProperty('attrs');
  });
});

// A wall-clock budget depends on the machine and its load, so it never gates
// `pnpm test` or a release. Run it on purpose with `pnpm test:perf`.
describe.runIf(import.meta.env.NOTE_PERF === '1')(
  'spelling performance',
  () => {
    // 20k words, one in ten misspelt, in 400 paragraphs.
    const big = doc(
      ...Array.from({ length: 400 }, (_, block) =>
        paragraph(
          Array.from({ length: 50 }, (_, index) =>
            index % 10 === 3
              ? 'wrold'
              : `word${'abcdefghij'[(block + index) % 10]}x`,
          )
            .join(' ')
            .replace(/\d/g, ''),
        ),
      ),
    );

    // One run: the longest stretch the main thread is busy while the whole note
    // is checked, sampled from the event loop, then the mean keystroke time.
    const measure = async () => {
      // A fresh checker, so every run asks for and renders every word.
      checker = newSpellChecker(() => backend);
      const editor = mount(big);
      let longest = 0;
      let last = performance.now();
      let sampling = true;
      const sample = () => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
        if (sampling) setTimeout(sample, 0);
      };
      sample();
      await new Promise((resolve) => setTimeout(resolve, SPELL_DEBOUNCE_MS));
      await vi.waitFor(() => expect(flagged(editor)).toHaveLength(2000), {
        timeout: 10_000,
        interval: 20,
      });
      sampling = false;

      editor.commands.setTextSelection(5);
      const started = performance.now();
      for (let i = 0; i < 20; i++) editor.commands.insertContent('a');
      const keystroke = (performance.now() - started) / 20;
      editor.destroy();
      return { longest, keystroke };
    };
    const median = (values: number[]) =>
      values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

    it('keeps keystrokes and background checking within budget', async () => {
      vi.useRealTimers();
      // A single sample also catches a GC pause or the OS preempting the test
      // process. Warm up once, then hold the median of three runs to budget.
      await measure();
      const runs = [await measure(), await measure(), await measure()];
      expect(median(runs.map(({ longest }) => longest))).toBeLessThan(50);
      expect(median(runs.map(({ keystroke }) => keystroke))).toBeLessThan(16);
    }, 30_000);
  },
);
