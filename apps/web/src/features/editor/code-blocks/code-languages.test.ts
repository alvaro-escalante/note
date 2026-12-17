import { describe, expect, it } from 'vitest';
import { findLanguage } from './code-languages.js';
import { valueSpans, valueTag } from './yaml-values.js';
import { tags } from '@lezer/highlight';

describe('code block languages', () => {
  it('knows mdx by its fence name', () => {
    expect(findLanguage('mdx')?.name).toBe('MDX');
    expect(findLanguage('md')?.name).toBe('Markdown');
  });

  it('parses front matter and fenced code', async () => {
    const support = await findLanguage('MDX')!.load();
    const tree = support.language.parser.parse(
      '---\ntitle: A\n---\n\n## Section\n',
    );
    expect(tree.toString()).toContain('Frontmatter');
    expect(tree.toString()).toContain('ATXHeading2');
  });

  it('tells strings, numbers and booleans apart in YAML', () => {
    expect(valueTag('My first post')).toBe(tags.string);
    expect(valueTag('cover.png')).toBe(tags.string);
    expect(valueTag('2026-12-20')).toBe(tags.number);
    expect(valueTag('-3.5')).toBe(tags.number);
    expect(valueTag('true')).toBe(tags.bool);
  });

  it('finds values in front matter, fenced code included', async () => {
    const support = await findLanguage('mdx')!.load();
    const text = [
      '---\ntitle: Outer\n---\n',
      '```mdx\n---\ndraft: true\n---\n```\n',
    ].join('\n');
    const tree = support.language.parser.parse(text);
    const spans = valueSpans(tree, { from: 0, to: text.length });
    expect(spans.map(({ from, to }) => text.slice(from, to))).toEqual([
      'Outer',
      'true',
    ]);
  });
});
