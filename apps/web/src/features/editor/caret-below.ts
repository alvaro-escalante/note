import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/** Whether a point is below the note's last line. */
export const belowContent = (view: EditorView, clientY: number): boolean => {
  const { doc } = view.state;
  const last = doc.lastChild;
  if (!last) return false;
  const dom = view.nodeDOM(doc.content.size - last.nodeSize);
  if (!(dom instanceof HTMLElement)) return false;
  return clientY > dom.getBoundingClientRect().bottom;
};

/**
 * A click below the note's last line starts typing on a line of its own
 * there. After an image (or another inline object) that is a new line in
 * the same paragraph, as blank lines always are; after a table or code
 * block it is a new paragraph. Otherwise the caret goes to the end.
 */
export const caretBelowContent = (view: EditorView): void => {
  const { doc, schema } = view.state;
  const last = doc.lastChild;
  const { hardBreak, paragraph } = schema.nodes;
  if (!last || !hardBreak || !paragraph) return;
  const tr = view.state.tr;
  const end = doc.content.size;
  if (last.isTextblock && !last.type.spec.code && doc.childCount > 1) {
    const tail = last.lastChild;
    if (tail && !tail.isText && tail.type !== hardBreak)
      tr.insert(end - 1, hardBreak.create());
    tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1));
  } else if (last.isTextblock && !last.type.spec.code) {
    tr.setSelection(TextSelection.create(tr.doc, end - 1));
  } else {
    tr.insert(end, paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, end + 1));
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
};

/** Clicks in the editor's own space below the last line. */
export const CaretBelow = Extension.create({
  name: 'caretBelow',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown(view, event) {
              if (
                event.button !== 0 ||
                event.shiftKey ||
                !view.editable ||
                event.target !== view.dom ||
                !belowContent(view, event.clientY)
              )
                return false;
              event.preventDefault();
              caretBelowContent(view);
              return true;
            },
          },
        },
      }),
    ];
  },
});
