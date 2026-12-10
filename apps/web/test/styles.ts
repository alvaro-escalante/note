import index from '../src/styles/index.css?raw';

// The app's stylesheet as one text, in the cascade order of styles/index.css.
const sheets = import.meta.glob<string>('../src/**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const imported = /@import '(\.\.?\/[\w/-]+\.css)';/g;

// styles/index.css imports './x.css' (its own folder) or '../x/y.css'.
const fromTest = (path: string) =>
  path.startsWith('../')
    ? `../src/${path.slice(3)}`
    : `../src/styles/${path.slice(2)}`;

export const styles = [
  "@import 'tailwindcss';",
  ...Array.from(index.matchAll(imported), ([, path = '']) => {
    const sheet = sheets[fromTest(path)];
    if (sheet === undefined) throw new Error(`Missing stylesheet ${path}`);
    return sheet;
  }),
].join('\n');
