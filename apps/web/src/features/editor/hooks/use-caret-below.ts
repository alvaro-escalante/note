import { type Editor } from '@tiptap/react';
import { useEffect } from 'react';
import { belowContent, caretBelowContent } from '../caret-below.js';

export const useCaretBelow = (editor: Editor | null, sourceMode: boolean) => {
  // A click in the space under the note starts a line below it.
  useEffect(() => {
    const scroller = editor?.view.dom.closest<HTMLElement>('.editor-scroll');
    if (!editor || !scroller || sourceMode) return;
    const mousedown = (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        !(
          event.target === scroller ||
          (event.target instanceof Element &&
            event.target.classList.contains('editor-content'))
        ) ||
        !editor.isEditable ||
        !belowContent(editor.view, event.clientY)
      )
        return;
      event.preventDefault();
      caretBelowContent(editor.view);
    };
    scroller.addEventListener('mousedown', mousedown);
    return () => scroller.removeEventListener('mousedown', mousedown);
  }, [editor, sourceMode]);
};
