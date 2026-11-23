import { id, type Json, type NoteBody, type TipTapNode } from '@notex/shared';
import { saveTiming } from './save-config.js';

function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key]!)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function hashBody(body: NoteBody) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical(body)),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function readContent(body: NoteBody) {
  const links = new Set<string>();
  const add = (value: unknown) => {
    const parsed = id.safeParse(value);
    if (parsed.success) links.add(parsed.data);
  };
  function render(node: TipTapNode): string {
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
    return children.join(
      ['paragraph', 'heading', 'codeBlock', 'noteLink'].includes(node.type)
        ? ''
        : node.type === 'tableRow'
          ? '\t'
          : '\n',
    );
  }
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
}

export function deriveContent(body: NoteBody) {
  const { bodyText, title, preview, links } = readContent(body);
  return { bodyText, title, preview, links: [...links] };
}

export async function prepareContent(body: NoteBody, immediate: boolean) {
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
  const hash = hashBody(body);
  const content = deriveContent(body);
  return { bodyHash: await hash, content };
}

const words = (value: string) => value.match(/[\p{L}\p{N}]+/gu) ?? [];
export function localTextSearch(query: string) {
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
    const tokens = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
    const lower = tokens.map(([word]) => word.toLowerCase());
    const matched = new Set<number>();
    let qualifies = false;
    for (const group of groups) {
      if (!group.length) continue;
      const indexes: number[] = [];
      const matches = group.every(({ terms, excluded }) => {
        let found = false;
        lower.forEach((_, i) => {
          if (!terms.every((term, delta) => lower[i + delta] === term)) return;
          found = true;
          if (!excluded) terms.forEach((_, delta) => indexes.push(i + delta));
        });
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
}
