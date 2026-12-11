import { noteBody, type NoteBody } from '@note/shared';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import { useEffect, useRef, type RefObject } from 'react';
import { hashBody } from '../../../data/localContent.js';
import type { Note } from '../../../data/repository.js';
import { sameBody, type Drafts } from '../drafts.js';
import { saveTiming } from '../../../data/save-config.js';
import { bodyJSON } from '../../spelling/extension.js';

/**
 * Applies a body that arrived from sync (or a resolved conflict) to the open
 * editor, as a minimal patch, once the user pauses typing.
 */
export const useRemoteBody = ({
  editor,
  drafts,
  note,
  lastEdit,
}: {
  editor: Editor | null;
  drafts: Drafts;
  note: Note;
  /** When the user last typed in this editor. */
  lastEdit: RefObject<number>;
}) => {
  const lastIncoming = useRef(note.body);
  const lastConflict = useRef<NoteBody | undefined>(undefined);
  useEffect(() => {
    if (!editor) return;
    const next = note.body;
    let doc: ProseMirrorNode | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const apply = async () => {
      clearTimeout(timer);
      if (cancelled || editor.isDestroyed || drafts.get(note.id).pending)
        return;
      const conflict = drafts.get(note.id).conflictBody;
      const confirmedConflict =
        conflict &&
        conflict !== lastConflict.current &&
        sameBody(conflict, next);
      if (!confirmedConflict && lastIncoming.current === next) return;
      if (!confirmedConflict && drafts.isOwnBody(note)) {
        lastIncoming.current = next;
        return;
      }
      const accept = () => {
        lastIncoming.current = next;
        lastConflict.current = conflict;
      };
      const delay =
        lastEdit.current + saveTiming.remoteApplyIdleMs - Date.now();
      if (editor.view.composing || (editor.isFocused && delay > 0)) {
        timer = setTimeout(() => void apply(), Math.max(delay, 50));
        return;
      }
      doc ??= editor.schema.nodeFromJSON(next);
      const current = editor.state.doc;
      if (current.eq(doc)) {
        accept();
        return;
      }
      let isEcho = false;
      if (note.bodyHash && globalThis.crypto?.subtle) {
        try {
          isEcho =
            (await hashBody(noteBody.parse(bodyJSON(current)))) ===
            note.bodyHash;
        } catch (error) {
          console.warn('Could not hash the editor document', error);
        }
      }
      if (
        cancelled ||
        editor.isDestroyed ||
        drafts.get(note.id).pending ||
        editor.state.doc !== current
      )
        return;
      if (editor.view.composing) {
        timer = setTimeout(() => void apply(), 50);
        return;
      }
      accept();
      if (isEcho) return;
      const { state, view } = editor;
      // Note-level settings (such as spell checking) live on the doc node.
      const incoming = doc;
      const withAttrs = (tr: typeof state.tr) => {
        for (const [name, value] of Object.entries(incoming.attrs))
          if (tr.doc.attrs[name] !== value) tr.setDocAttribute(name, value);
        return tr;
      };
      const diffStart = current.content.findDiffStart(doc.content);
      if (diffStart === null) {
        view.dispatch(
          withAttrs(state.tr)
            .setMeta('preventUpdate', true)
            .setMeta('addToHistory', false),
        );
        return;
      }
      const start = diffStart;
      const end = current.content.findDiffEnd(doc.content);
      const overlap = Math.max(0, start - Math.min(end?.a ?? 0, end?.b ?? 0));
      const patch = withAttrs(
        state.tr.replace(
          start,
          (end?.a ?? current.content.size) + overlap,
          doc.slice(start, (end?.b ?? doc.content.size) + overlap),
        ),
      );
      // Some structural changes cannot be represented by the minimal slice.
      const tr = patch.doc.eq(doc)
        ? patch
        : withAttrs(state.tr.replaceWith(0, current.content.size, doc.content));
      if (tr !== patch && state.selection instanceof TextSelection) {
        const { anchor, head } = state.selection;
        const max = tr.doc.content.size;
        tr.setSelection(
          TextSelection.between(
            tr.doc.resolve(Math.min(anchor, max)),
            tr.doc.resolve(Math.min(head, max)),
          ),
        );
      }
      view.dispatch(
        tr.setMeta('preventUpdate', true).setMeta('addToHistory', false),
      );
    };
    const reconcile = () => void apply();
    reconcile();
    const unsubscribe = drafts.subscribe(reconcile);
    editor.on('blur', reconcile);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
      editor.off('blur', reconcile);
    };
  }, [editor, drafts, note]);
};
