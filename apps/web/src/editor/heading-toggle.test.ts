import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';

const rules = (selector: RegExp) =>
  [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, head]) => selector.test(head!))
    .map(([, head, body]) => ({ head: head!.trim(), body: body! }));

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
