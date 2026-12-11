import { CellSelection } from '@tiptap/pm/tables';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { EditorMenuTarget } from '../spelling/editor-menu.js';
import { misspellingAt } from '../spelling/extension.js';

/** Right-click in the note: opens the editor menu (Shift keeps the browser's). */
export const openContextMenu = (
  view: EditorView,
  event: MouseEvent,
  show: (target: EditorMenuTarget) => void,
) => {
  // Shift keeps the browser's own menu.
  if (event.shiftKey) return false;
  event.preventDefault();
  const at = view.posAtCoords({
    left: event.clientX,
    top: event.clientY,
  });
  const cell =
    event.target instanceof Element && event.target.closest('td, th') !== null;
  // The table items act on the cell clicked, so the caret moves
  // there unless the selection is already in that cell or spans cells.
  if (cell && at) {
    const { selection, doc } = view.state;
    const $at = doc.resolve(at.pos);
    const inCell = (depth: number) =>
      ['tableCell', 'tableHeader'].includes($at.node(depth).type.name);
    let depth = $at.depth;
    while (depth > 0 && !inCell(depth)) depth--;
    const outside =
      depth > 0 &&
      !(selection instanceof CellSelection) &&
      (selection.from < $at.start(depth) || selection.to > $at.end(depth));
    if (outside)
      view.dispatch(view.state.tr.setSelection(TextSelection.near($at)));
  }
  show({
    point: { x: event.clientX, y: event.clientY },
    flag: at ? misspellingAt(view.state, at.pos) : undefined,
    table: cell,
  });
  return true;
};

/**
 * A click on a note link opens that note; Cmd or Ctrl and click (or any click
 * while read only) opens a web link in the browser.
 */
export const followLink = (
  view: EditorView,
  event: MouseEvent,
  open: (id: string) => void,
) => {
  const link =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-note-id]')
      : null;
  if (!link?.dataset.noteId) {
    const external =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[href]')
        : null;
    if (!external || (!event.metaKey && !event.ctrlKey && view.editable))
      return false;
    event.preventDefault();
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(external.protocol))
      window.open(external.href, '_blank', 'noopener,noreferrer');
    return true;
  }
  event.preventDefault();
  open(link.dataset.noteId);
  return true;
};
