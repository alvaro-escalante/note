import { describe, expect, it } from 'vitest';
import { styles } from '../../../../test/styles.js';

// Splits a selector list on its top-level commas only.
const selectorList = (list: string) => {
  const parts = [''];
  let depth = 0;
  for (const char of list) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (char === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
};

// A nested rule's selector written out in full: `&` stands for the parent,
// and a selector without `&` is a descendant of it.
const uncommented = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').trim();

const resolve = (child: string, parent: string | undefined) => {
  if (parent === undefined) return child;
  return selectorList(uncommented(parent))
    .flatMap((outer) =>
      selectorList(uncommented(child)).map((inner) =>
        inner.includes('&')
          ? inner.replaceAll('&', outer)
          : `${outer} ${inner}`,
      ),
    )
    .join(', ');
};

// Every rule that holds declarations, with nested selectors resolved. At-rules
// (@media, @supports) pass their parent's selector through unchanged.
const flatRules = (() => {
  const found: { head: string; body: string }[] = [];
  const open: {
    selector: string | undefined;
    index: number;
    nested: boolean;
  }[] = [];
  let text = '';
  for (const char of styles) {
    if (char === '{') {
      const parent = open.at(-1);
      if (parent) parent.nested = true;
      const head = text;
      const selector = uncommented(head).startsWith('@')
        ? parent?.selector
        : resolve(head, parent?.selector);
      open.push({ selector, index: found.length, nested: false });
      found.push({ head: selector ?? head, body: '' });
      text = '';
    } else if (char === '}') {
      const block = open.pop();
      if (block && !block.nested) found[block.index]!.body = text;
      text = '';
    } else text += char;
  }
  return found.filter((rule) => rule.body !== '');
})();

const rules = (selector: RegExp) =>
  flatRules
    .filter(({ head }) => selector.test(head))
    .map(({ head, body }) => ({ head: head.trim(), body }));

describe('heading collapse chevron', () => {
  it('has no background or pill on hover or focus, only a colour change', () => {
    const toggle = rules(/\.heading-toggle/);
    for (const { head, body } of toggle) {
      if (!/hover|focus|active/.test(head)) continue;
      expect(body, head).not.toMatch(/background:\s*var\(/);
      expect(body, head).not.toMatch(
        /border-radius|padding|inline-size|block-size/,
      );
    }
    const reset = rules(/\.tiptap \.heading-toggle:is\(:hover, :focus/)[0]!;
    expect(reset.body).toContain('background: transparent');
    expect(reset.body).toContain('box-shadow: none');
    const hover = rules(
      /\.tiptap \.heading-toggle:is\(:hover, :focus-visible\)/,
    )[0]!;
    expect(hover.body).toContain('color: var(--ink)');
  });

  it('keeps a visible focus-visible ring that cannot shift layout', () => {
    const focus = rules(/^\s*\.heading-toggle:focus-visible\s*$/)[0]!;
    expect(focus.body).toMatch(/outline: 2px solid/);
  });

  it('keeps hidden blocks empty whatever their own spacing (mono lines, subheadings)', () => {
    const hidden = rules(/\.tiptap \.heading-hidden\s*$/)[0]!;
    for (const property of ['block-size', 'margin', 'padding', 'border'])
      expect(hidden.body).toMatch(new RegExp(`${property}: 0 !important`));
    const tight = rules(/\.heading-hidden\):not\(:first-child\)/)[0]!;
    expect(tight.head).toContain(':not(.heading-hidden)');
  });
});
