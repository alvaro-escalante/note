import {
  id,
  isLockedNoteBody,
  type Json,
  type NoteBody,
  type TipTapNode,
} from '@note/shared';
import { saveTiming } from './save-config.js';

const canonical = (value: Json): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const fields = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key]!)}`)
      .join(',');
    return `{${fields}}`;
  }
  return JSON.stringify(value);
};

export const hashBody = async (body: NoteBody) => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical(body)),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
};

export type NoteThumbnail = {
  id: string;
  mime: string;
  size: number;
  name: string;
};
const thumbnailMime = /^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon)$/i;
// Blocks that count as "by the heading": the title line and the two after it.
const THUMBNAIL_BLOCKS = 3;

// The note list shows an image placed next to the note's heading, like Notes.
const leadImage = (body: NoteBody): NoteThumbnail | undefined => {
  const find = (node: TipTapNode): NoteThumbnail | undefined => {
    const attrs = node.attrs ?? {};
    if (
      node.type === 'attachment' &&
      typeof attrs.attachmentId === 'string' &&
      typeof attrs.mime === 'string' &&
      thumbnailMime.test(attrs.mime)
    )
      return {
        id: attrs.attachmentId,
        mime: attrs.mime,
        size: Number(attrs.size) || 0,
        name: typeof attrs.originalName === 'string' ? attrs.originalName : '',
      };
    for (const child of node.content ?? []) {
      const found = find(child);
      if (found) return found;
    }
  };
  for (const block of (body.content ?? []).slice(0, THUMBNAIL_BLOCKS)) {
    const found = find(block);
    if (found) return found;
  }
};

// Text between a block's children: none inside a line, a tab between
// table cells, a line break between other blocks.
const separatorFor = (type: string) => {
  if (['paragraph', 'heading', 'codeBlock', 'noteLink'].includes(type))
    return '';
  return type === 'tableRow' ? '\t' : '\n';
};

export const readContent = (body: NoteBody) => {
  const links = new Set<string>();
  const add = (value: unknown) => {
    const parsed = id.safeParse(value);
    if (parsed.success) links.add(parsed.data);
  };
  const render = (node: TipTapNode): string => {
    if (node.type === 'noteLink') add(node.attrs?.noteId);
    for (const mark of node.marks ?? []) {
      if (mark.type === 'noteLink') add(mark.attrs?.noteId);
      const href = mark.attrs?.href;
      if (
        mark.type === 'link' &&
        typeof href === 'string' &&
        href.startsWith('notex://note/')
      )
        add(href.slice('notex://note/'.length));
    }
    if (node.type === 'text') return node.text ?? '';
    if (node.type === 'hardBreak') return '\n';
    const children = (node.content ?? []).map(render);
    if (
      !children.length &&
      node.type === 'noteLink' &&
      typeof node.attrs?.label === 'string'
    )
      return node.attrs.label;
    return children.join(separatorFor(node.type));
  };
  const bodyText = render(body).replace(/\r\n?/g, '\n');
  return {
    bodyText,
    title: (bodyText.split('\n', 1)[0] ?? '').trim(),
    preview:
      bodyText
        .slice(0, 320)
        .match(/[\s\S]/gu)
        ?.slice(0, 160)
        .join('') ?? '',
    links,
  };
};

// A locked note (lock/crypto.ts) keeps only its title in plain text.
const isLocked = isLockedNoteBody;

export const deriveContent = (body: NoteBody) => {
  const { bodyText, title, preview, links } = readContent(body);
  if (isLocked(body))
    return {
      bodyText: title,
      title,
      preview: '',
      thumbnail: undefined,
      links: [] as string[],
      locked: true as const,
    };
  return {
    bodyText,
    title,
    preview,
    thumbnail: leadImage(body),
    links: [...links],
  };
};

export const deriveAndHash = async (body: NoteBody) => {
  const hash = hashBody(body);
  const content = deriveContent(body);
  return { bodyHash: await hash, content };
};

type Prepared = Awaited<ReturnType<typeof deriveAndHash>>;
let worker: Worker | undefined;
let createWorker: (() => Worker) | undefined;
export const configureContentWorker = (create: () => Worker) => {
  createWorker = create;
};
let serial = 0;
const pending = new Map<
  number,
  {
    resolve(value: Prepared): void;
    reject(error: Error): void;
    timeout: ReturnType<typeof setTimeout>;
  }
>();

const workerContent = (body: NoteBody): Promise<Prepared> => {
  if (!worker) {
    worker = createWorker!();
    const fail = () => {
      worker?.terminate();
      worker = undefined;
      for (const job of pending.values()) {
        clearTimeout(job.timeout);
        job.reject(new Error('Document processing worker failed.'));
      }
      pending.clear();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({
      data,
    }: MessageEvent<{ id: number; result?: Prepared; error?: string }>) => {
      const job = pending.get(data.id);
      pending.delete(data.id);
      clearTimeout(job?.timeout);
      if (data.result) job?.resolve(data.result);
      else job?.reject(new Error(data.error ?? 'Document processing failed.'));
    };
  }
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Document processing timed out.'));
    }, 5000);
    pending.set(id, { resolve, reject, timeout });
    try {
      worker!.postMessage({ id, body });
    } catch (error) {
      pending.delete(id);
      clearTimeout(timeout);
      reject(error);
    }
  });
};

export const prepareContent = async (body: NoteBody, immediate: boolean) => {
  if (!immediate && typeof requestIdleCallback === 'function') {
    await new Promise<void>((resolve) => {
      const run = () => {
        clearTimeout(timer);
        cancelIdleCallback(idle);
        resolve();
      };
      const idle = requestIdleCallback(run, {
        timeout: saveTiming.contentIdleTimeoutMs,
      });
      const timer = setTimeout(run, saveTiming.contentIdleTimeoutMs);
    });
  }
  // Single large text blocks and documents with many top-level blocks both qualify.
  const large =
    (body.content?.length ?? 0) >= 75 ||
    body.content?.some((node) =>
      node.content?.some((child) => (child.text?.length ?? 0) >= 16_000),
    );
  if (large && createWorker && typeof Worker === 'function') {
    try {
      return await workerContent(body);
    } catch (error) {
      console.warn(
        'Document worker unavailable; saving on the renderer',
        error,
      );
    }
  }
  return deriveAndHash(body);
};

const words = (value: string) => value.match(/[\p{L}\p{N}]+/gu) ?? [];
const indexText = (text: string) => {
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
  const lower = tokens.map(([word]) => word.toLowerCase());
  const positions = new Map<string, number[]>();
  lower.forEach((word, i) => {
    const indexes = positions.get(word);
    if (indexes) indexes.push(i);
    else positions.set(word, [i]);
  });
  return { tokens, lower, positions };
};

export const createTextIndex = () => {
  const entries = new Map<string, ReturnType<typeof indexText>>();
  const budget = 250_000;
  let weight = 0;
  return (text: string) => {
    const cached = entries.get(text);
    const entry = cached ?? indexText(text);
    const cost = Math.max(1, entry.tokens.length, Math.ceil(text.length / 8));
    if (cached) entries.delete(text);
    else if (cost <= budget) {
      while (weight + cost > budget) {
        const [key, removed] = entries.entries().next().value!;
        entries.delete(key);
        weight -= Math.max(1, removed.tokens.length, Math.ceil(key.length / 8));
      }
      weight += cost;
    }
    if (cost <= budget) entries.set(text, entry);
    return entry;
  };
};

export const localTextSearch = (query: string, index = indexText) => {
  const clauses = query.match(/-?"[^"]*"|-?[\p{L}\p{N}]+/gu) ?? [];
  const groups: { terms: string[]; excluded: boolean }[][] = [[]];
  for (const clause of clauses) {
    if (clause.toUpperCase() === 'OR' && groups.at(-1)!.length) {
      groups.push([]);
      continue;
    }
    const terms = words(clause.toLowerCase());
    if (terms.length)
      groups.at(-1)!.push({ terms, excluded: clause.startsWith('-') });
  }
  return (text: string) => {
    const { tokens, lower, positions } = index(text);
    const matched = new Set<number>();
    let qualifies = false;
    for (const group of groups) {
      if (!group.length) continue;
      const indexes: number[] = [];
      const matches = group.every(({ terms, excluded }) => {
        let found = false;
        for (const i of positions.get(terms[0]!) ?? []) {
          if (!terms.every((term, delta) => lower[i + delta] === term))
            continue;
          if (excluded) return false;
          found = true;
          terms.forEach((_, delta) => indexes.push(i + delta));
        }
        return found !== excluded;
      });
      if (matches) {
        qualifies = true;
        indexes.forEach((i) => matched.add(i));
      }
    }
    if (!qualifies) return null;
    let first = Infinity;
    for (const index of matched) first = Math.min(first, index);
    const start = Number.isFinite(first) ? Math.max(0, first - 6) : 0;
    const selection = tokens.slice(start, start + 24);
    const end = tokens[start + selection.length]?.index ?? text.length;
    let cursor = start > 0 ? tokens[start]!.index : 0;
    let snippet = start > 0 ? '…' : '';
    selection.forEach((token, i) => {
      if (!matched.has(start + i)) return;
      const index = token.index;
      snippet += `${text.slice(cursor, index)}[[${token[0]}]]`;
      cursor = index + token[0].length;
    });
    snippet += text.slice(cursor, end).trimEnd();
    if (end < text.length) snippet += '…';
    return { rank: matched.size, snippet };
  };
};
