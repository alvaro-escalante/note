import { type Editor } from '@tiptap/react';
import { type Transaction } from '@tiptap/pm/state';
import { useEffect, useRef, useState } from 'react';
import { markdownToDoc } from '../markdown-paste.js';
import { docToMarkdown } from '../markdown-serialize.js';

/** Marks transactions that come from the Markdown source view. */
export const SOURCE_EDIT = 'markdownSource';
const SOURCE_APPLY_MS = 400;

/** The Markdown source view: a plain text editor over the same document. */
export const useMarkdownSource = (editor: Editor | null) => {
  const [sourceMode, setSourceMode] = useState(false);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  // The Markdown last generated from, or applied to, the document.
  const sourceBase = useRef('');
  useEffect(() => {
    if (!editor || !sourceMode) return;
    const textarea = sourceRef.current;
    if (!textarea) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = () => {
      clearTimeout(timer);
      timer = undefined;
      const text = textarea.value;
      if (editor.isDestroyed || text === sourceBase.current) return;
      sourceBase.current = text;
      const { state, view } = editor;
      const doc = markdownToDoc(text, state.schema, textarea.ownerDocument);
      view.dispatch(
        state.tr
          .replaceWith(0, state.doc.content.size, doc.content)
          .setMeta(SOURCE_EDIT, true),
      );
    };
    // Parsing waits for a pause in typing, off the keystroke path.
    const input = () => {
      clearTimeout(timer);
      timer = setTimeout(apply, SOURCE_APPLY_MS);
    };
    // Remote changes refresh the source while it has no local edits.
    const transaction = ({ transaction }: { transaction: Transaction }) => {
      if (
        !transaction.docChanged ||
        transaction.getMeta(SOURCE_EDIT) ||
        timer !== undefined ||
        textarea.value !== sourceBase.current
      )
        return;
      sourceBase.current = docToMarkdown(editor.state.doc);
      textarea.value = sourceBase.current;
    };
    textarea.addEventListener('input', input);
    editor.on('transaction', transaction);
    return () => {
      textarea.removeEventListener('input', input);
      editor.off('transaction', transaction);
      // Leaving the view, or the note, keeps what was typed.
      if (timer !== undefined) apply();
    };
  }, [editor, sourceMode]);
  const toggleSource = () => {
    if (!editor) return;
    if (!sourceMode) sourceBase.current = docToMarkdown(editor.state.doc);
    else requestAnimationFrame(() => editor.isDestroyed || editor.view.focus());
    setSourceMode(!sourceMode);
  };
  return { sourceMode, sourceRef, sourceBase, toggleSource };
};
