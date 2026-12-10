import { Extension } from '@tiptap/core';
import { AllSelection, Plugin, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/**
 * Paints the text selection as one continuous rounded shape (VS Code style):
 * full line-height rows that join across line and paragraph gaps, with
 * rounded outer corners and curved inner corners where rows of different
 * widths meet. The native ::selection is made transparent in styles/base.css.
 *
 * Cost: nothing while the selection is empty (every keystroke), so typing
 * stays off this path. Code blocks keep CodeMirror's own selection.
 */
type Line = { left: number; right: number; top: number; bottom: number };
type Point = [number, number];

const RADIUS = 4;
/** Horizontal breathing room around the selected text (px). */
const PAD_X = 6;
/** A row that continues onto the next one shows the line break this wide. */
const BREAK = 6;
/** Rows closer than this (px) join into one shape, like paragraph margins. */
const JOIN = 28;
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6';

const textNodesIn = (range: Range): Text[] => {
  const root = range.commonAncestorContainer;
  if (root.nodeType === Node.TEXT_NODE) return [root as Text];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      range.intersectsNode(node) &&
      node.nodeValue &&
      !node.parentElement?.closest('.cm-editor, [contenteditable="false"]')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    nodes.push(node as Text);
  return nodes;
};

const lineHeightOf = (element: Element, cache: Map<Element, number>) => {
  let height = cache.get(element);
  if (height === undefined) {
    const style = getComputedStyle(element);
    height = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    cache.set(element, height);
  }
  return height;
};

const measure = (view: EditorView, origin: DOMRect): Line[] => {
  const { from, to } = view.state.selection;
  const start = view.domAtPos(from);
  const end = view.domAtPos(to);
  const range = document.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch {
    return [];
  }
  const heights = new Map<Element, number>();
  const rects: Line[] = [];
  const piece = document.createRange();
  for (const node of textNodesIn(range)) {
    const lineHeight = lineHeightOf(node.parentElement!, heights);
    piece.selectNodeContents(node);
    if (node === range.startContainer) piece.setStart(node, range.startOffset);
    if (node === range.endContainer) piece.setEnd(node, range.endOffset);
    for (const rect of Array.from(piece.getClientRects?.() ?? [])) {
      if (!rect.width) continue;
      // Grow the glyph box to the full line box.
      const pad = Math.max(0, (lineHeight - rect.height) / 2);
      rects.push({
        left: rect.left - origin.left - PAD_X,
        right: rect.right - origin.left + PAD_X,
        top: rect.top - origin.top - pad,
        bottom: rect.bottom - origin.top + pad,
      });
    }
  }
  // Empty paragraphs inside the selection show as a short block.
  const root = range.commonAncestorContainer;
  if (root instanceof Element)
    for (const block of Array.from(root.querySelectorAll(BLOCKS))) {
      if (block.textContent || !range.intersectsNode(block)) continue;
      if (block.closest('.cm-editor')) continue;
      const box = block.getBoundingClientRect();
      const lineHeight = lineHeightOf(block, heights);
      const top = box.top - origin.top + (box.height - lineHeight) / 2;
      const left = box.left - origin.left - PAD_X;
      rects.push({ left, right: left + BREAK, top, bottom: top + lineHeight });
    }

  // Merge fragments that share a visual line (bold, links, marks...).
  rects.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Line[] = [];
  for (const rect of rects) {
    const middle = (rect.top + rect.bottom) / 2;
    const line = lines.find((l) => middle > l.top && middle < l.bottom);
    if (line) {
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
      line.top = Math.min(line.top, rect.top);
      line.bottom = Math.max(line.bottom, rect.bottom);
    } else lines.push({ ...rect });
  }
  lines.sort((a, b) => a.top - b.top);
  // Every row but the last carries its line break.
  for (let i = 0; i < lines.length - 1; i++) lines[i]!.right += BREAK;
  return lines;
};

/** Split rows into touching groups, closing small vertical gaps. */
const groups = (lines: Line[]): Line[][] => {
  const result: Line[][] = [];
  for (const line of lines) {
    const group = result.at(-1);
    const last = group?.at(-1);
    if (group && last && line.top - last.bottom <= JOIN) {
      const middle = (last.bottom + line.top) / 2;
      last.bottom = middle;
      line.top = middle;
      group.push(line);
    } else result.push([line]);
  }
  return result;
};

/** Outline of stacked rows: down the right edge, back up the left edge. */
const outline = (rows: Line[]): Point[] => {
  const points: Point[] = [];
  const push = (x: number, y: number) => {
    const last = points.at(-1);
    if (last && Math.abs(last[0] - x) < 0.5 && Math.abs(last[1] - y) < 0.5)
      return;
    points.push([x, y]);
  };
  push(rows[0]!.left, rows[0]!.top);
  for (const row of rows) {
    push(row.right, row.top);
    push(row.right, row.bottom);
  }
  for (const row of [...rows].reverse()) {
    push(row.left, row.bottom);
    push(row.left, row.top);
  }
  const first = points[0]!;
  const last = points.at(-1)!;
  if (Math.abs(first[0] - last[0]) < 0.5 && Math.abs(first[1] - last[1]) < 0.5)
    points.pop();
  // Drop points that sit on a straight edge.
  return points.filter((point, i) => {
    const prev = points[(i - 1 + points.length) % points.length]!;
    const next = points[(i + 1) % points.length]!;
    return !(
      (Math.abs(prev[0] - point[0]) < 0.5 &&
        Math.abs(point[0] - next[0]) < 0.5) ||
      (Math.abs(prev[1] - point[1]) < 0.5 && Math.abs(point[1] - next[1]) < 0.5)
    );
  });
};

/** Round every corner (convex and concave) with a quadratic curve. */
const roundedPath = (points: Point[]): string => {
  const n = points.length;
  if (n < 3) return '';
  const toward = (from: Point, to: Point, distance: number): Point => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const r = Math.min(distance, length / 2);
    return [
      from[0] + ((to[0] - from[0]) / length) * r,
      from[1] + ((to[1] - from[1]) / length) * r,
    ];
  };
  const f = (p: Point) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  let d = '';
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]!;
    const point = points[i]!;
    const next = points[(i + 1) % n]!;
    const a = toward(point, prev, RADIUS);
    const b = toward(point, next, RADIUS);
    d += `${i ? 'L' : 'M'}${f(a)}Q${f(point)} ${f(b)}`;
  }
  return `${d}Z`;
};

const paint = (layer: HTMLElement, lines: Line[]) => {
  const d = groups(lines)
    .map((rows) => roundedPath(outline(rows)))
    .join('');
  layer.innerHTML = d
    ? `<svg width="100%" height="100%"><path d="${d}"/></svg>`
    : '';
};

export const SelectionPaint = Extension.create({
  name: 'selectionPaint',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        view(view) {
          const layer = document.createElement('div');
          layer.className = 'selection-layer';
          layer.setAttribute('aria-hidden', 'true');
          let frame = 0;
          let painted = false;
          const draw = () => {
            frame = 0;
            const { selection } = view.state;
            const text =
              (selection instanceof TextSelection ||
                selection instanceof AllSelection) &&
              !selection.empty;
            if (!text) {
              if (painted) layer.replaceChildren();
              painted = false;
              return;
            }
            // React mounts view.dom into EditorContent after the plugin
            // starts, so (re)attach next to the editor when painting.
            const host = view.dom.parentElement;
            if (!host) return;
            if (layer.parentElement !== host) host.prepend(layer);
            paint(layer, measure(view, layer.getBoundingClientRect()));
            painted = true;
          };
          const schedule = () => {
            if (!frame) frame = requestAnimationFrame(draw);
          };
          // Reflow (pane resize, images loading) moves the lines.
          const resize =
            typeof ResizeObserver === 'undefined'
              ? undefined
              : new ResizeObserver(() => {
                  if (painted) schedule();
                });
          resize?.observe(view.dom);
          return {
            update(view, previous) {
              const { selection } = view.state;
              if (selection.empty && !painted) return;
              if (
                selection.eq(previous.selection) &&
                view.state.doc.eq(previous.doc)
              )
                return;
              schedule();
            },
            destroy() {
              cancelAnimationFrame(frame);
              resize?.disconnect();
              layer.remove();
            },
          };
        },
      }),
    ];
  },
});
