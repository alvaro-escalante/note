import index from '../src/styles/index.css?raw';

// The app's stylesheet as one text, in the cascade order of styles/index.css.
const sheets = import.meta.glob<string>('../src/styles/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const imported = /@import '\.\/([\w-]+\.css)';/g;

export const styles = [
  "@import 'tailwindcss';",
  ...Array.from(
    index.matchAll(imported),
    ([, name]) => sheets[`../src/styles/${name}`],
  ),
].join('\n');
