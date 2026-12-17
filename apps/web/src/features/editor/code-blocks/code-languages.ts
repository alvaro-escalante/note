// The languages a code block knows: CodeMirror's list, with Markdown also
// colouring its front matter and fenced code, MDX added on top of it, and
// YAML values coloured by type.
import { LanguageDescription, LanguageSupport } from '@codemirror/language';
import { languages as bundled } from '@codemirror/language-data';
import { yamlValues } from './yaml-values.js';

export const findLanguage = (value: string): LanguageDescription | undefined =>
  languages.find((entry) =>
    [entry.name, ...entry.alias, ...entry.extensions].some(
      (name) => name.toLowerCase() === value.toLowerCase(),
    ),
  );

const loadMarkdown = async () => {
  const [{ markdown }, { yamlFrontmatter }] = await Promise.all([
    import('@codemirror/lang-markdown'),
    import('@codemirror/lang-yaml'),
  ]);
  const support = yamlFrontmatter({
    content: markdown({ codeLanguages: (info) => findLanguage(info) ?? null }),
  });
  return new LanguageSupport(support.language, [support.support, yamlValues]);
};

const loadYaml = async () => {
  const { yaml } = await import('@codemirror/lang-yaml');
  const support = yaml();
  return new LanguageSupport(support.language, [support.support, yamlValues]);
};

export const languages: LanguageDescription[] = [
  ...bundled.filter(({ name }) => name !== 'Markdown' && name !== 'YAML'),
  LanguageDescription.of({
    name: 'YAML',
    alias: ['yml'],
    extensions: ['yaml', 'yml'],
    load: loadYaml,
  }),
  LanguageDescription.of({
    name: 'Markdown',
    extensions: ['md', 'markdown', 'mkd'],
    load: loadMarkdown,
  }),
  LanguageDescription.of({
    name: 'MDX',
    extensions: ['mdx'],
    load: loadMarkdown,
  }),
];
