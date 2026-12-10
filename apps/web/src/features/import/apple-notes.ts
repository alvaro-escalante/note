import { getSchema } from '@tiptap/core';
import type { NoteBody } from '@note/shared';
import type { NotesRepository } from '../../data/repository.js';
import type { AttachmentService } from '../attachments/service.js';
import { attachmentExtension } from '../attachments/editor.js';
import { MAX_UPLOAD_BYTES } from '../attachments/storage.js';
import { extensions } from '../editor/extensions.js';
import { markdownToDoc } from '../editor/markdown-paste.js';

// Apple Notes (macOS 26 / iOS 26) exports a note as a .md file; a note with
// images or files comes as a folder holding the .md and its media, linked
// from the Markdown with relative paths. Picking several exports, or a folder
// of them, imports each .md as a new local note that then syncs as usual.

export interface ImportResult {
  notes: number;
  attachments: number;
  /** Files that could not be imported, by name. */
  skipped: string[];
}

const pathOf = (file: File) =>
  (file.webkitRelativePath || file.name).replace(/\\/g, '/');
const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);
const hidden = (path: string) => path.split('/').some((p) => p.startsWith('.'));
const isWebAddress = (href: string) =>
  /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href);

/** Joins a relative link to its note's folder, resolving . and .. */
const resolve = (dir: string, href: string) => {
  const parts: string[] = [];
  for (const part of `${dir}${href}`.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
};

const decode = (href: string) => {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
};

const attr = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

// ![alt](path) and [text](path), with an optional <...> or "title".
const linkPattern =
  /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\n]*?)(?:\s+"[^"\n]*")?\s*\)/g;

/**
 * Replaces links to local files with what `place` returns for them, leaving
 * web links and links to missing files as they are (missing ones as text).
 */
const rewriteLinks = (
  markdown: string,
  place: (href: string) => string | undefined,
) => {
  return markdown.replace(linkPattern, (whole, bang, label, raw) => {
    const href = String(raw).replace(/^<|>$/g, '').trim();
    if (!href || isWebAddress(href)) return whole;
    return place(decode(href.split('#')[0]!)) ?? (bang ? label : whole);
  });
};

const firstLine = (markdown: string) =>
  markdown
    .split('\n')
    .find((line) => line.trim())
    ?.replace(/^#+\s*/, '')
    .replace(/[*_`]/g, '')
    .trim() ?? '';
const stem = (path: string) => baseOf(path).replace(/\.[^.]+$/, '');
// File names lose characters such as / and :, so compare letters only.
const loose = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export const importMarkdownNotes = async (
  picked: readonly File[],
  options: {
    repo: NotesRepository;
    attachments?: AttachmentService;
    folderId?: string | null;
  },
): Promise<ImportResult> => {
  const files = picked.filter((file) => !hidden(pathOf(file)));
  const notes = files.filter((file) => isMarkdown(pathOf(file)));
  const media = new Map<string, File>();
  const byName = new Map<string, File[]>();
  for (const file of files) {
    if (isMarkdown(pathOf(file))) continue;
    media.set(pathOf(file), file);
    const name = baseOf(pathOf(file)).toLowerCase();
    byName.set(name, [...(byName.get(name) ?? []), file]);
  }
  const notesIn = new Map<string, number>();
  for (const note of notes) {
    const dir = dirOf(pathOf(note));
    notesIn.set(dir, (notesIn.get(dir) ?? 0) + 1);
  }
  // The nearest folder above a media file that holds a note.
  const ownerDir = (path: string) => {
    let dir = dirOf(path);
    while (dir && !notesIn.has(dir)) dir = dirOf(dir.slice(0, -1));
    return dir;
  };
  const schema = getSchema([...extensions(() => false), attachmentExtension()]);
  const result: ImportResult = { notes: 0, attachments: 0, skipped: [] };
  const used = new Set<File>();

  for (const file of notes) {
    const path = pathOf(file);
    const dir = dirOf(path);
    try {
      let markdown = (await file.text()).replace(/^\uFEFF/, '');
      const find = (href: string) => {
        const exact = media.get(resolve(dir, href));
        if (exact) return exact;
        // Same file name anywhere in the pick, when it is unambiguous.
        const named = byName.get(baseOf(href).toLowerCase());
        return named?.length === 1 ? named[0] : undefined;
      };
      const linked: File[] = [];
      const usable = (candidate: File) =>
        options.attachments && candidate.size <= MAX_UPLOAD_BYTES;
      rewriteLinks(markdown, (href) => {
        const found = find(href);
        if (found && usable(found) && !linked.includes(found))
          linked.push(found);
        return undefined;
      });
      // A note's own export folder: media it does not link still belongs to it.
      const unlinked = [...media.values()].filter(
        (other) =>
          ownerDir(pathOf(other)) === dir &&
          notesIn.get(dir) === 1 &&
          !linked.includes(other) &&
          usable(other),
      );
      const id = crypto.randomUUID();
      const all = [...linked, ...unlinked];
      const items =
        all.length && options.attachments
          ? await options.attachments.enqueue(id, all)
          : [];
      const span = (index: number) => {
        const item = items[index]!;
        return `<span data-attachment-id="${attr(item.id)}" data-filename="${attr(item.originalName)}" data-mime="${attr(item.mime)}" data-size="${item.size}">${attr(item.originalName)}</span>`;
      };
      markdown = rewriteLinks(markdown, (href) => {
        const found = find(href);
        const index = found ? all.indexOf(found) : -1;
        return index >= 0 ? span(index) : undefined;
      });
      if (unlinked.length)
        markdown += `\n\n${unlinked.map((_, i) => span(linked.length + i)).join(' ')}\n`;
      // Notes takes its title from the first line; keep the export's name
      // when the Markdown does not start with it.
      const title = stem(path);
      if (title && loose(firstLine(markdown)) !== loose(title))
        markdown = `# ${title}\n\n${markdown}`;
      const body = markdownToDoc(
        markdown,
        schema,
        document,
      ).toJSON() as NoteBody;
      try {
        await options.repo.createNote({
          id,
          body,
          editedAt: new Date(file.lastModified || Date.now()).toISOString(),
          folderId: options.folderId ?? null,
        });
      } catch (error) {
        await Promise.all(
          items.map((item) => options.attachments?.cancel(item.id)),
        );
        throw error;
      }
      for (const item of all) used.add(item);
      result.notes++;
      result.attachments += items.length;
    } catch {
      result.skipped.push(baseOf(path));
    }
  }
  for (const file of media.values())
    if (!used.has(file) && file.size > MAX_UPLOAD_BYTES)
      result.skipped.push(baseOf(pathOf(file)));
  return result;
};
