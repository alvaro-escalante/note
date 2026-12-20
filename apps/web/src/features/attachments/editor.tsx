import { mergeAttributes, Node } from '@tiptap/core';
import {
  endImageMove,
  movingImageIn,
  startImageMove,
} from './download/drag-out.js';
import { Paperclip } from 'lucide-react';
import { attachmentNode, endInsertion } from './end-of-note.js';
import { draggedImage, noteRowAt, startImageCopy } from './drag-copy.js';
import { copyImage } from './copy-image.js';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { AttachmentCard } from './view.js';
import type { AttachmentService } from './service.js';
import { isPreviewable, type AttachmentItem } from './storage.js';
import { attachmentHref } from './download/href.js';
import { t } from '../../shared/i18n/i18n.js';
import { useDragOut } from './hooks/use-drag-out.js';
import { useAttachmentEntries } from './hooks/use-attachment-entries.js';

interface EditorAttachmentsOptions {
  service: AttachmentService;
  noteId: string;
  onError(error: unknown): void;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    attachment: {
      addAttachments: (
        files: readonly File[],
        options?: { atEnd?: boolean },
      ) => ReturnType;
    };
  }
}

type Range = { from: number; to: number };
type Bookmark = { token: symbol; range?: Range };
const bookmarks = new PluginKey<Map<symbol, Range>>('attachmentInsertion');

// Resized images keep a largest width as a percentage of the note column,
// so they scale with the window. No width at all is the default: half the
// column (styles/editor-tables-images.css).
const MIN_WIDTH = 10;
export const imageWidth = (value: unknown) => {
  const width = Math.round(Number(value));
  return width >= MIN_WIDTH && width <= 100 ? width : null;
};

const ResizeHandle = ({
  column,
  onResize,
}: {
  column: () => HTMLElement;
  onResize(width: number | null, frame: HTMLElement | null): void;
}) => (
  <span
    className="attachment-resize-handle"
    role="separator"
    aria-orientation="vertical"
    aria-label={t('Resize image')}
    title={t('Drag to resize · double-click for full width')}
    onDoubleClick={(event) => onResize(100, event.currentTarget.parentElement)}
    onPointerDown={(event) => {
      const handle = event.currentTarget;
      const element = handle.parentElement;
      if (!element || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      handle.setPointerCapture(event.pointerId);
      // Keeps the image's edge on while dragging, even off the image.
      element.toggleAttribute('data-resizing', true);
      const start = event.clientX;
      const from = element.getBoundingClientRect().width;
      const full = column().clientWidth || from;
      let width: number | null = null;
      // Live feedback only touches the element style; the note changes once.
      const move = (next: PointerEvent) => {
        const percent = ((from + next.clientX - start) / full) * 100;
        width = imageWidth(Math.min(100, Math.max(MIN_WIDTH, percent)));
        element.style.maxWidth = `${width ?? 100}%`;
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        element.toggleAttribute('data-resizing', false);
        onResize(width, element);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    }}
  />
);

const AttachmentNodeView = ({
  node,
  extension,
  editor,
  deleteNode,
  updateAttributes,
  getPos,
}: NodeViewProps) => {
  const { service, noteId, onError } =
    extension.options as EditorAttachmentsOptions;
  const item: AttachmentItem = {
    id: String(node.attrs.attachmentId ?? ''),
    noteId,
    originalName: String(node.attrs.originalName || 'Attachment'),
    mime: String(node.attrs.mime ?? ''),
    size: Number(node.attrs.size),
  };
  const entries = useAttachmentEntries(service, noteId) ?? [];
  const entry = entries.find((candidate) => candidate.item.id === item.id);
  const image = isPreviewable(item);
  const width = image ? imageWidth(node.attrs.width) : null;
  const resizedTo = width ? `${width}%` : undefined;
  const dragOut = useDragOut(
    service,
    item,
    entry?.available === true,
    editor,
    getPos,
  );
  return (
    <NodeViewWrapper
      as="span"
      className="editor-attachment"
      contentEditable={false}
      // TipTap only lets ProseMirror move a node view when the drag starts on
      // a [data-drag-handle]; without it the browser drags the bare <img>.
      draggable={editor.isEditable || Object.keys(dragOut).length > 0}
      data-drag-handle={editor.isEditable ? '' : undefined}
      {...dragOut}
      data-width={width ?? undefined}
      style={{
        display: 'inline-block',
        // An image is as wide as it shows (styles/editor-tables-images.css), at most the width
        // it was resized to, or half the column when it never was.
        maxWidth: image ? resizedTo : '100%',
      }}
    >
      <AttachmentCard
        service={service}
        entry={entry ?? { item, available: false }}
        controls={editor.isEditable}
        onError={onError}
        onRemove={editor.isEditable ? deleteNode : undefined}
        noteTitle={() => editor.state.doc.firstChild?.textContent || 'Untitled'}
      />
      {image && editor.isEditable && (
        <ResizeHandle
          column={() => editor.view.dom}
          onResize={(next, element) => {
            if (element) element.style.maxWidth = next ? `${next}%` : '';
            updateAttributes({ width: next });
          }}
        />
      )}
    </NodeViewWrapper>
  );
};

const itemOf = (
  attrs: Record<string, unknown>,
  noteId: string,
): AttachmentItem => ({
  id: String(attrs.attachmentId ?? ''),
  noteId,
  originalName: String(attrs.originalName || 'Attachment'),
  mime: String(attrs.mime ?? ''),
  size: Number(attrs.size),
});

const transferFiles = (transfer: DataTransfer | null) => {
  if (!transfer) return [];
  if (transfer.files.length) return Array.from(transfer.files);
  return Array.from(transfer.items ?? []).flatMap(
    (item) => item.getAsFile() ?? [],
  );
};

export const attachmentExtension = (options?: EditorAttachmentsOptions) =>
  Node.create({
    name: 'attachment',
    group: 'inline',
    inline: true,
    atom: true,
    draggable: true,

    addOptions: () => options,

    addAttributes() {
      return {
        attachmentId: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-attachment-id'),
          renderHTML: (attrs) => ({ 'data-attachment-id': attrs.attachmentId }),
        },
        originalName: {
          default: '',
          parseHTML: (element) => element.getAttribute('data-filename') ?? '',
          renderHTML: (attrs) => ({ 'data-filename': attrs.originalName }),
        },
        mime: {
          default: 'application/octet-stream',
          parseHTML: (element) =>
            element.getAttribute('data-mime') ?? 'application/octet-stream',
          renderHTML: (attrs) => ({ 'data-mime': attrs.mime }),
        },
        size: {
          default: 0,
          parseHTML: (element) =>
            Number(element.getAttribute('data-size') || 0),
          renderHTML: (attrs) => ({ 'data-size': attrs.size }),
        },
        width: {
          default: null,
          parseHTML: (element) =>
            imageWidth(element.getAttribute('data-width')),
          renderHTML: (attrs) =>
            attrs.width ? { 'data-width': attrs.width } : {},
        },
      };
    },

    parseHTML() {
      return [{ tag: 'span[data-attachment-id]' }];
    },

    renderHTML({ node, HTMLAttributes }) {
      const { originalName } = node.attrs;
      return [
        'span',
        mergeAttributes(HTMLAttributes),
        originalName || 'Attachment',
      ];
    },

    renderText({ node }) {
      return String(node.attrs.originalName || 'Attachment');
    },

    addNodeView() {
      return options ? ReactNodeViewRenderer(AttachmentNodeView) : null;
    },

    addCommands() {
      return {
        addAttachments:
          (files, attach) =>
          ({ editor, dispatch }) => {
            if (!options || !editor.isEditable || files.length === 0)
              return false;
            if (dispatch) {
              // TipTap dispatches the command transaction after this callback returns.
              queueMicrotask(() => {
                if (editor.isDestroyed) return;
                if (attach?.atEnd)
                  insertFiles(editor, options, files, undefined, true);
                else insertFiles(editor, options, files);
              });
            }
            return true;
          },
      };
    },

    addProseMirrorPlugins() {
      const editor = this.editor;
      return [
        new Plugin({
          key: bookmarks,
          state: {
            init: () => new Map(),
            apply(tr, previous) {
              const next = new Map(
                [...previous].map(([key, range]) => [
                  key,
                  {
                    from: tr.mapping.map(range.from),
                    to: tr.mapping.map(range.to),
                  },
                ]),
              );
              const bookmark = tr.getMeta(bookmarks) as Bookmark | undefined;
              if (bookmark?.range) next.set(bookmark.token, bookmark.range);
              else if (bookmark) next.delete(bookmark.token);
              return next;
            },
          },
          // A drop or paste (a drag in the note, or one back from Finder)
          // that would put an image in or above the title does not happen.
          // Loading or syncing a note is never held back.
          filterTransaction: (tr, state) =>
            !['drop', 'paste'].includes(tr.getMeta('uiEvent') as string) ||
            attachmentsIn(tr.doc.firstChild) <=
              attachmentsIn(state.doc.firstChild),
          props: {
            handlePaste(view, event) {
              const files = transferFiles(event.clipboardData);
              if (!options || !view.editable || !files.length) return false;
              event.preventDefault();
              insertFiles(editor, options, files);
              return true;
            },
            handleDOMEvents: {
              // Cmd/Ctrl+C on a selected image copies the image itself.
              copy(view, event) {
                const selection = view.state.selection;
                if (
                  !options ||
                  !(selection instanceof NodeSelection) ||
                  selection.node.type.name !== 'attachment'
                )
                  return false;
                const item = itemOf(selection.node.attrs, options.noteId);
                if (!isPreviewable(item)) return false;
                event.preventDefault();
                void options.service
                  .downloadFile(item, new AbortController().signal)
                  .then((blob) => blob && copyImage(blob))
                  .catch(options.onError);
                return true;
              },
              // An image moved within the note: the window handlers below
              // take its drop wherever ProseMirror can't place it.
              dragstart(view, event) {
                const target = event.target as Element | null;
                const element = target?.closest?.('.editor-attachment');
                if (event.defaultPrevented || !element) return false;
                startImageMove(view);
                // Remembered so it can be dropped on a note in the column.
                const node = view.state.doc.nodeAt(view.posAtDOM(element, 0));
                if (options && node?.type.name === 'attachment') {
                  const item = itemOf(node.attrs, options.noteId);
                  if (isPreviewable(item))
                    startImageCopy({ item, service: options.service });
                }
                return false;
              },
            },
            handleDrop(view, event, _slice, moved) {
              const files = transferFiles(event.dataTransfer);
              if (!options || !view.editable || moved || !files.length)
                return false;
              event.preventDefault();
              // A new image always lands after the last line.
              insertFiles(editor, options, files, undefined, true);
              return true;
            },
          },
        }),
      ];
    },
  });

// Images and files never go in the title, or above it. A place there
// becomes the start of the line below the title.
const attachmentsIn = (node: PMNode | null) => {
  let count = 0;
  node?.descendants((child) => {
    if (child.type.name === 'attachment') count++;
  });
  return count;
};
const belowTitle = (doc: PMNode, range: Range): Range => {
  const title = doc.firstChild;
  if (!title || range.from >= title.nodeSize) return range;
  return { from: title.nodeSize, to: Math.max(title.nodeSize, range.to) };
};

// The image being moved: ProseMirror keeps its selection while dragging.
const movedImage = (view: EditorView) => {
  const dragging = view.dragging as { node?: NodeSelection } | null;
  const selection = dragging?.node ?? view.state.selection;
  if (!(selection instanceof NodeSelection)) return undefined;
  if (selection.node.type.name !== 'attachment') return undefined;
  return selection;
};

// ProseMirror moves the image itself only when the drop is on a line of
// the note below the title.
const dropsOnText = (view: EditorView, event: globalThis.DragEvent) => {
  if (
    !(event.target instanceof globalThis.Node) ||
    !view.dom.contains(event.target)
  )
    return false;
  const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
  return !!at && at.pos >= (view.state.doc.firstChild?.nodeSize ?? 0);
};

// Moves an image to a line of its own just below the title, or at the end.
const moveImage = (
  view: EditorView,
  from: number,
  node: PMNode,
  top: boolean,
) => {
  const tr = view.state.tr.delete(from, from + node.nodeSize);
  const { doc } = tr;
  const { hardBreak, paragraph } = view.state.schema.nodes;
  const title = doc.firstChild;
  if (!title || !hardBreak || !paragraph) return;
  const index = top ? 1 : doc.childCount - 1;
  const block = index > 0 ? doc.maybeChild(index) : null;
  if (block?.isTextblock && !block.type.spec.code) {
    const lineBreak = block.content.size ? [hardBreak.create()] : [];
    if (top) tr.insert(title.nodeSize + 1, [node, ...lineBreak]);
    else tr.insert(doc.content.size - 1, [...lineBreak, node]);
  } else
    tr.insert(
      top ? title.nodeSize : doc.content.size,
      paragraph.create(null, node),
    );
  view.dispatch(tr.setMeta('uiEvent', 'drop').scrollIntoView());
};

// Dropped above the title, below the last line or anywhere off the note's
// lines, the browser would paste its own copy (the green "+"). The image
// moves below the title or to the end instead, and the cursor shows a move.
if (typeof window !== 'undefined') {
  window.addEventListener(
    'dragover',
    (event) => {
      if (!movingImageIn() || !event.dataTransfer) return;
      // Over a note in the notes column the image is copied, not moved.
      if (draggedImage() && noteRowAt(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    },
    true,
  );
  window.addEventListener(
    'drop',
    (event) => {
      const view = movingImageIn();
      if (!view || dropsOnText(view, event)) return;
      if (draggedImage() && noteRowAt(event)) return;
      event.preventDefault();
      event.stopPropagation();
      endImageMove();
      const image = movedImage(view);
      if (!image || view.isDestroyed || !view.editable) return;
      const title = view.nodeDOM(0);
      const top =
        title instanceof HTMLElement &&
        event.clientY < title.getBoundingClientRect().bottom;
      moveImage(view, image.from, image.node, top);
    },
    true,
  );
}

const insertFiles = (
  editor: import('@tiptap/core').Editor,
  options: EditorAttachmentsOptions,
  files: readonly File[],
  range: Range = editor.state.selection,
  atEnd = false,
) => {
  const token = Symbol();
  editor.view.dispatch(editor.state.tr.setMeta(bookmarks, { token, range }));
  void options.service
    .enqueue(options.noteId, files)
    .then(async (items) => {
      const bookmark = editor.isDestroyed
        ? undefined
        : bookmarks.getState(editor.state)?.get(token);
      const target = bookmark && belowTitle(editor.state.doc, bookmark);
      const nodes = items.map(attachmentNode);
      const end = atEnd ? endInsertion(editor.state.doc, nodes) : undefined;
      if (
        !target ||
        !editor.isEditable ||
        !(end
          ? editor.commands.insertContentAt(end.pos, end.content)
          : editor.commands.insertContentAt(target, nodes))
      ) {
        await Promise.all(items.map((item) => options.service.cancel(item.id)));
      }
    })
    .catch(options.onError)
    .finally(() => {
      if (!editor.isDestroyed)
        editor.view.dispatch(editor.state.tr.setMeta(bookmarks, { token }));
    });
};

export const AttachmentPicker = ({
  editor,
}: {
  editor: import('@tiptap/core').Editor | null;
}) => (
  <label className="attachment-picker toolbar-icon" title={t('Attach files')}>
    <Paperclip aria-hidden="true" />
    <input
      aria-label={t('Attach files')}
      type="file"
      multiple
      disabled={!editor?.isEditable}
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        editor?.commands.addAttachments(files);
      }}
    />
  </label>
);

export { attachmentHref };
