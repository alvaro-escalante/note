import { describe, expect, it } from 'vitest';
import { exportFileName, noteHtmlDocument } from './export-note.js';

describe('note export', () => {
  it('names files after the note title, safely', () => {
    expect(exportFileName('Trip: plans/ideas', 'md')).toBe(
      'Trip_ plans_ideas.md',
    );
    expect(exportFileName('  ', 'pdf')).toBe('Untitled note.pdf');
  });

  it('wraps the note in a standalone, escaped document', () => {
    const html = noteHtmlDocument('<b>x</b>', '<p>Hi</p>');
    expect(html).toContain('<title>&lt;b&gt;x&lt;/b&gt;</title>');
    expect(html).toContain('<body><p>Hi</p></body>');
    expect(html).not.toContain('<script');
  });
});
