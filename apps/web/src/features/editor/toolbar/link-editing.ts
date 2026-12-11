import { getMarkRange, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { noteLabel, type LinkTarget } from './link-dialog.js';

/** The text a link is being added to or edited on. */
export type LinkSelection = {
  from: number;
  to: number;
  doc: ProseMirrorNode;
  name: string;
  href: string;
  shortcut?: boolean;
};

/** The link under the selection, or the selected text, to edit as a link. */
export const linkAtSelection = (editor: Editor): LinkSelection => {
  const { doc, selection, schema } = editor.state;
  const { $from } = selection;
  const link = schema.marks.link;
  const existing = link && getMarkRange($from, link);
  const editing = existing && selection.to <= existing.to;
  const { from, to } = editing ? existing : selection;
  return {
    from,
    to,
    doc,
    name: doc.textBetween(from, to, ' '),
    href:
      editing && link
        ? (link.isInSet(doc.resolve(from).nodeAfter?.marks ?? [])?.attrs.href ??
          '')
        : '',
  };
};

/** Puts a web link or a note link on the text; false when it cannot. */
export const applyLink = (
  editor: Editor,
  selection: LinkSelection,
  target: LinkTarget,
  name: string,
) => {
  if (!editor.isEditable) return false;
  const { from, to, doc, shortcut } = selection;
  if (editor.state.doc !== doc) return false;
  const { schema, tr } = editor.state;
  const link = schema.marks.link;
  const noteLink = schema.nodes.noteLink;
  if ('note' in target) {
    const $from = doc.resolve(from);
    if (
      !noteLink ||
      !$from.sameParent(doc.resolve(to)) ||
      !$from.parent.inlineContent ||
      $from.parent.type.spec.code
    )
      return false;
    const node = noteLink.create({
      noteId: target.note.id,
      label: name || noteLabel(target.note),
    });
    tr.replaceWith(
      from,
      to,
      shortcut || from === to ? [node, schema.text(' ')] : node,
    );
    if (!tr.doc.nodeAt(from)?.eq(node)) return false;
    tr.setSelection(
      TextSelection.create(
        tr.doc,
        from + node.nodeSize + (shortcut || from === to ? 1 : 0),
      ),
    );
  } else {
    if (!link) return false;
    const mark = link.create({ href: target.href });
    if (!shortcut && from !== to && name === selection.name.trim()) {
      let textOnly = true;
      doc.nodesBetween(from, to, (node) => {
        if (node.isInline && !node.isText) textOnly = false;
      });
      if (!textOnly) return false;
      tr.removeMark(from, to, link).addMark(from, to, mark);
      if (!tr.doc.rangeHasMark(from, to, link)) return false;
    } else {
      const $from = doc.resolve(from);
      if (
        !$from.sameParent(doc.resolve(to)) ||
        !$from.parent.type.allowsMarkType(link)
      )
        return false;
      const marks = link.removeFromSet($from.marks());
      const content = schema.text(name || target.href, mark.addToSet(marks));
      if (!mark.isInSet(content.marks)) return false;
      tr.replaceWith(from, to, content);
      tr.setSelection(TextSelection.create(tr.doc, from + content.nodeSize));
    }
    tr.removeStoredMark(link);
  }
  if (tr.docChanged) editor.view.dispatch(tr.scrollIntoView());
  return true;
};
