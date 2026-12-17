import { describe, expect, it } from 'vitest';
import { detectLanguage } from './detect-language.js';

describe('detectLanguage', () => {
  it.each([
    ['Shell', '# update first\nsudo apt update\nsudo apt install -y syncthing'],
    ['Shell', 'ssh -L 8384:localhost:8384 user@host.local'],
    ['Shell', '#!/usr/bin/env bash\nset -e\nrun_it'],
    ['Python', 'import os\n\ndef main():\n    print(os.getcwd())'],
    [
      'TypeScript',
      'interface Note {\n  id: string;\n}\nconst a: Note = { id: "x" };',
    ],
    ['JavaScript', "import x from 'y';\nconst a = () => x();\nconsole.log(a);"],
    ['JSON', '{\n  "name": "note",\n  "private": true\n}'],
    ['HTML', '<!doctype html>\n<html><body><p>Hi</p></body></html>'],
    ['CSS', '.tiptap h2 {\n  margin-top: 1rem;\n}'],
    ['SQL', 'SELECT id, title FROM notes WHERE deleted_at IS NULL;'],
    [
      'YAML',
      'services:\n  api:\n    image: note\n    ports:\n      - "3000:3000"',
    ],
    ['Dockerfile', 'FROM node:22\nWORKDIR /app\nRUN pnpm install'],
    [
      'MDX',
      '---\ntitle: My first post\ntags: [docker]\ndraft: true\n---\n\nAn intro.\n\n## First section',
    ],
    [
      'MDX',
      "import Chart from './chart';\n\n## Sales\n\nSee [the data](d.csv).",
    ],
    ['Markdown', 'Then create the file:\n\n```mdx\n---\ntitle: A\n---\n```'],
  ])('finds %s', (language, code) => {
    expect(detectLanguage(code)).toBe(language);
  });

  it('leaves prose, addresses and short snippets as plain text', () => {
    expect(detectLanguage('Remember to buy milk and eggs.')).toBeNull();
    expect(detectLanguage('192.168.1.10')).toBeNull();
    expect(detectLanguage('abc')).toBeNull();
    expect(detectLanguage('')).toBeNull();
  });
});
