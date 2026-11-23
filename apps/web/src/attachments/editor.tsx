import { mergeAttributes, Node } from '@tiptap/core';
import { Paperclip } from 'lucide-react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { AttachmentCard, useAttachmentEntries } from './view.js';
import type { AttachmentService } from './service.js';
import type { AttachmentItem } from './storage.js';
import { attachmentHref } from './href.js';
import {
  ATTACHMENT_DROP_EVENT,
  takePendingAttachmentDrop,
  type AttachmentDropEventDetail,
} from './pending-drop.js';

interface EditorAttachmentsOptions {
  service: AttachmentService;
  noteId: string;
  onError(error: unknown): void;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    attachment: {
      addAttachments: (files: readonly File[]) => ReturnType;
    };
  }
}

type Range = { from: number; to: number };
type Bookmark = { token: symbol; range?: Range };
const bookmarks = new PluginKey<Map<symbol, Range>>('attachmentInsertion');

function AttachmentNodeView({ node, extension, editor }: NodeViewProps) {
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
  return (
    <NodeViewWrapper
      as="span"
      className="editor-attachment"
      contentEditable={false}
      style={{ display: 'inline-block', maxWidth: '100%' }}
    >
      <AttachmentCard
        service={service}
        entry={entry ?? { item, available: false }}
        controls={editor.isEditable}
        onError={onError}
      />
    </NodeViewWrapper>
  );
}

function transferFiles(transfer: DataTransfer | null) {
  if (!transfer) return [];
  if (transfer.files.length) return Array.from(transfer.files);
  return Array.from(transfer.items ?? []).flatMap(
    (item) => item.getAsFile() ?? [],
  );
}

export function attachmentExtension(options?: EditorAttachmentsOptions) {
  return Node.create({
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
          (files) =>
          ({ editor, dispatch }) => {
            if (!options || !editor.isEditable || files.length === 0)
              return false;
            if (dispatch) {
              // TipTap dispatches the command transaction after this callback returns.
              queueMicrotask(() => {
                if (!editor.isDestroyed) insertFiles(editor, options, files);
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
          props: {
            handlePaste(view, event) {
              const files = transferFiles(event.clipboardData);
              if (!options || !view.editable || !files.length) return false;
              event.preventDefault();
              insertFiles(editor, options, files);
              return true;
            },
            handleDrop(view, event, _slice, moved) {
              const files = transferFiles(event.dataTransfer);
              if (!options || !view.editable || moved || !files.length)
                return false;
              event.preventDefault();
              const pos = view.posAtCoords({
                left: event.clientX,
                top: event.clientY,
              })?.pos;
              insertFiles(
                editor,
                options,
                files,
                pos === undefined ? undefined : { from: pos, to: pos },
              );
              return true;
            },
          },
          view() {
            const consume = () => {
              if (!options) return;
              const files = takePendingAttachmentDrop(options.noteId);
              if (files?.length) insertFiles(editor, options, files);
            };
            // Handle files already pending when this editor mounts (the
            // "create note, then attach" flow from the drop overlay).
            consume();
            const handler = (event: Event) => {
              const detail = (event as CustomEvent<AttachmentDropEventDetail>)
                .detail;
              if (options && detail?.noteId === options.noteId) consume();
            };
            window.addEventListener(ATTACHMENT_DROP_EVENT, handler);
            return {
              destroy() {
                window.removeEventListener(ATTACHMENT_DROP_EVENT, handler);
              },
            };
          },
        }),
      ];
    },
  });
}

function insertFiles(
  editor: import('@tiptap/core').Editor,
  options: EditorAttachmentsOptions,
  files: readonly File[],
  range: Range = editor.state.selection,
) {
  const token = Symbol();
  editor.view.dispatch(editor.state.tr.setMeta(bookmarks, { token, range }));
  void options.service
    .enqueue(options.noteId, files)
    .then(async (items) => {
      const target = editor.isDestroyed
        ? undefined
        : bookmarks.getState(editor.state)?.get(token);
      if (
        !target ||
        !editor.isEditable ||
        !editor.commands.insertContentAt(
          target,
          items.map((item) => ({
            type: 'attachment',
            attrs: {
              attachmentId: item.id,
              originalName: item.originalName,
              mime: item.mime,
              size: item.size,
            },
          })),
        )
      ) {
        await Promise.all(items.map((item) => options.service.cancel(item.id)));
      }
    })
    .catch(options.onError)
    .finally(() => {
      if (!editor.isDestroyed)
        editor.view.dispatch(editor.state.tr.setMeta(bookmarks, { token }));
    });
}

export function AttachmentPicker({
  editor,
}: {
  editor: import('@tiptap/core').Editor | null;
}) {
  return (
    <label className="attachment-picker toolbar-icon" title="Attach files">
      <Paperclip aria-hidden="true" />
      <input
        aria-label="Attach files"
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
}

export { attachmentHref };
