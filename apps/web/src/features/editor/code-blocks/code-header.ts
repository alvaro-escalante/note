import { languages } from './code-languages.js';
import { t } from '../../../shared/i18n/i18n.js';
import { copyToClipboard } from '../../../platform/clipboard.js';

const icons = import.meta.glob<string>('./language-icons/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});

const languageIcons: Record<string, string> = {
  JavaScript: 'javascript',
  TypeScript: 'typescript',
  JSX: 'react',
  TSX: 'react',
  Python: 'python',
  Go: 'go',
  Rust: 'rust',
  Java: 'java',
  C: 'c',
  'C++': 'cplusplus',
  'C#': 'csharp',
  PHP: 'php',
  Ruby: 'ruby',
  Swift: 'swift',
  Kotlin: 'kotlin',
  SQL: 'azuresqldatabase',
  HTML: 'html5',
  CSS: 'css3',
  JSON: 'json',
  YAML: 'yaml',
  Markdown: 'markdown',
  MDX: 'markdown',
  Shell: 'bash',
  Dockerfile: 'docker',
};

const icon = (shape: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
const brackets = icon('<path d="m8 6-6 6 6 6m8-12 6 6-6 6"/>');
const text = icon('<path d="M5 5h14M5 10h14M5 15h14M5 20h8"/>');
export const chevron = icon('<path d="m6 9 6 6 6-6"/>');
const clipboard = icon(
  '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>',
);
const check = icon('<path d="m5 12 4 4L19 6"/>');
const trash = icon(
  '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>',
);

// Picking Plain text stores it, so automatic detection leaves the block alone.
export const PLAIN_TEXT = 'plaintext';
const plainText = {
  name: t('Plain text'),
  value: PLAIN_TEXT,
  terms: ['text', 'txt'],
};
const options = [
  plainText,
  ...[...languages]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => ({
      name: entry.name,
      value: entry.name,
      terms: [...entry.alias, ...entry.extensions],
    })),
];

const languageLabel = (name: string) => {
  const graphic = document.createElement('span');
  graphic.className = 'code-icon';
  graphic.setAttribute('aria-hidden', 'true');
  graphic.innerHTML =
    icons[`./language-icons/${languageIcons[name]}.svg`] ??
    (name === plainText.name ? text : brackets);
  const label = document.createElement('span');
  label.className = 'code-language-name';
  label.textContent = name;
  return [graphic, label];
};

export const createCodeHeader = ({
  changeLanguage,
  readCode,
  readHtml,
  focusEditor,
  removeBlock,
}: {
  changeLanguage: (language: string | null) => void;
  readCode: () => string;
  /** The code as a code block, so pasting it into a note keeps it one. */
  readHtml?: () => string;
  focusEditor: () => void;
  /** Deletes the whole code block as one undoable edit. */
  removeBlock: () => void;
}) => {
  const bar = document.createElement('div');
  bar.className = 'code-bar';
  const picker = document.createElement('button');
  picker.type = 'button';
  picker.className = 'code-language';
  picker.setAttribute('aria-haspopup', 'dialog');
  picker.setAttribute('aria-expanded', 'false');

  const popup = document.createElement('div');
  popup.className = 'code-language-popup';
  popup.id = `languages-${crypto.randomUUID()}`;
  popup.hidden = true;
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', t('Choose code language'));
  picker.setAttribute('aria-controls', popup.id);

  const search = document.createElement('input');
  search.type = 'text';
  search.placeholder = t('Search languages');
  search.autocomplete = 'off';
  search.spellcheck = false;
  search.setAttribute('aria-label', t('Search languages'));
  search.setAttribute('role', 'combobox');
  search.setAttribute('aria-autocomplete', 'list');
  search.setAttribute('aria-expanded', 'false');

  const list = document.createElement('div');
  list.id = `${popup.id}-options`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', t('Languages'));
  search.setAttribute('aria-controls', list.id);
  const empty = document.createElement('div');
  empty.className = 'code-language-empty';
  empty.setAttribute('role', 'status');
  popup.append(search, list, empty);

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'code-copy';
  copy.title = t('Copy code');
  copy.setAttribute('aria-label', t('Copy code'));
  copy.innerHTML = clipboard;
  const status = document.createElement('span');
  status.className = 'sr-only';
  status.setAttribute('role', 'status');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'code-delete';
  remove.title = t('Delete code block');
  remove.setAttribute('aria-label', t('Delete code block'));
  remove.innerHTML = trash;
  remove.addEventListener('click', removeBlock);
  bar.append(picker, popup, copy, remove, status);

  let selected = plainText.name;
  let rows: HTMLElement[] = [];
  let active = -1;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let copyRequest = 0;

  const close = (restoreFocus: boolean) => {
    if (popup.hidden) return;
    popup.hidden = true;
    picker.setAttribute('aria-expanded', 'false');
    search.setAttribute('aria-expanded', 'false');
    search.removeAttribute('aria-activedescendant');
    if (restoreFocus) focusEditor();
  };

  const activate = (index: number) => {
    rows[active]?.removeAttribute('data-active');
    active = index;
    const row = rows[active];
    if (!row) {
      search.removeAttribute('aria-activedescendant');
      return;
    }
    row.setAttribute('data-active', '');
    search.setAttribute('aria-activedescendant', row.id);
    const bounds = row.getBoundingClientRect();
    const visible = list.getBoundingClientRect();
    if (bounds.top < visible.top) list.scrollTop -= visible.top - bounds.top;
    if (bounds.bottom > visible.bottom)
      list.scrollTop += bounds.bottom - visible.bottom;
  };

  const renderOptions = (initial = false) => {
    const query = search.value.trim().toLowerCase();
    const matches = options.filter(({ name, terms }) =>
      [name, ...terms].some((term) => term.toLowerCase().includes(query)),
    );
    rows = matches.map(({ name, value }, index) => {
      const row = document.createElement('div');
      row.id = `${list.id}-${index}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(name === selected));
      row.append(...languageLabel(name));
      row.addEventListener('mousedown', (event) => event.preventDefault());
      row.addEventListener('click', () => {
        changeLanguage(value);
        close(true);
      });
      return row;
    });
    list.replaceChildren(...rows);
    empty.textContent = rows.length ? '' : t('No matching languages');
    active = -1;
    const current = matches.findIndex(({ name }) => name === selected);
    const first = initial && current >= 0 ? current : 0;
    activate(rows.length ? first : -1);
  };

  const open = () => {
    if (!popup.hidden) return;
    search.value = '';
    popup.hidden = false;
    picker.setAttribute('aria-expanded', 'true');
    search.setAttribute('aria-expanded', 'true');
    const bounds = bar.getBoundingClientRect();
    const pane = bar.closest('.editor-pane')?.getBoundingClientRect();
    const below = (pane?.bottom ?? window.innerHeight) - bounds.bottom;
    const above = bounds.top - (pane?.top ?? 0);
    const opensAbove = below < 240 && above > below;
    popup.toggleAttribute('data-above', opensAbove);
    popup.style.setProperty(
      '--language-list-height',
      `${Math.max(48, Math.min(208, (opensAbove ? above : below) - 48))}px`,
    );
    search.focus({ preventScroll: true });
    renderOptions(true);
  };

  picker.addEventListener('click', () => (popup.hidden ? open() : close(true)));
  picker.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    open();
  });
  search.addEventListener('input', () => renderOptions());
  search.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      rows[active]?.click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (rows.length) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        activate((active + step + rows.length) % rows.length);
      }
    }
  });
  popup.addEventListener('focusout', (event) => {
    if (
      event.relatedTarget !== picker &&
      !popup.contains(event.relatedTarget as Node | null)
    )
      close(false);
  });
  picker.addEventListener('blur', (event) => {
    if (!popup.contains(event.relatedTarget as Node | null)) close(false);
  });

  const resetCopy = () => {
    clearTimeout(copyTimer);
    copy.innerHTML = clipboard;
    copy.removeAttribute('data-copied');
    status.textContent = '';
  };
  copy.addEventListener('click', async () => {
    const ticket = ++copyRequest;
    resetCopy();
    try {
      await copyToClipboard(readCode(), readHtml?.());
      if (ticket !== copyRequest) return;
      copy.innerHTML = check;
      copy.setAttribute('data-copied', '');
      status.textContent = t('Copied');
      copyTimer = setTimeout(resetCopy, 1500);
    } catch {
      if (ticket === copyRequest) status.textContent = 'Clipboard unavailable';
    }
  });

  return {
    dom: bar,
    setLanguage(name: string) {
      selected = name;
      const arrow = document.createElement('span');
      arrow.className = 'code-icon';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.innerHTML = chevron;
      picker.replaceChildren(...languageLabel(name), arrow);
      picker.setAttribute('aria-label', `Code language: ${name}`);
      if (!popup.hidden) renderOptions(true);
    },
    setEditable(editable: boolean) {
      picker.disabled = !editable;
      remove.hidden = !editable;
      if (!editable) close(popup.contains(document.activeElement));
    },
    destroy() {
      copyRequest++;
      clearTimeout(copyTimer);
    },
  };
};
