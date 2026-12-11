import { createHash } from 'node:crypto';
import { id, type Json, type NoteBody, type TipTapNode } from '@note/shared';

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

export const hashJson = (value: Json) =>
  createHash('sha256').update(canonical(value)).digest('hex');

// Text between a block's children: none inside a line, a tab between
// table cells, a line break between other blocks.
const separatorFor = (type: string) => {
  if (['paragraph', 'heading', 'codeBlock', 'noteLink'].includes(type))
    return '';
  return type === 'tableRow' ? '\t' : '\n';
};

export const derive = (body: NoteBody) => {
  const links = new Set<string>();
  const link = (target: unknown) => {
    const parsed = id.safeParse(target);
    if (parsed.success) links.add(parsed.data);
  };
  const href = (value: unknown) => {
    if (typeof value === 'string' && value.startsWith('notex://note/')) {
      link(value.slice('notex://note/'.length));
    }
  };
  const render = (node: TipTapNode): string => {
    if (node.type === 'noteLink') link(node.attrs?.noteId);
    for (const mark of node.marks ?? []) {
      if (mark.type === 'link') href(mark.attrs?.href);
      if (mark.type === 'noteLink') link(mark.attrs?.noteId);
    }
    if (node.type === 'text') return node.text ?? '';
    if (node.type === 'hardBreak') return '\n';
    const children = (node.content ?? []).map(render);
    if (
      children.length === 0 &&
      node.type === 'noteLink' &&
      typeof node.attrs?.label === 'string'
    ) {
      return node.attrs.label;
    }
    return children.join(separatorFor(node.type));
  };
  const bodyText = render(body).replace(/\r\n?/g, '\n');
  return {
    bodyText,
    title: (bodyText.split('\n', 1)[0] ?? '').trim(),
    bodyHash: hashJson(body),
    links: [...links],
  };
};

export const clampEditTime = (editedAt: string, now: Date) =>
  new Date(Math.min(Date.parse(editedAt), now.getTime()));
