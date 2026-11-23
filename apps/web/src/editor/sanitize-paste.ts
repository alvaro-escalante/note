import { Extension } from '@tiptap/core';
import { DOMParser, type ParseOptions } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

export function sanitizePasteDOM(root: ParentNode) {
  for (const element of Array.from(
    root.querySelectorAll('span, font, script, style, [style], [class]'),
  )) {
    const tag = element.localName;
    if (tag === 'style' || tag === 'script') {
      element.remove();
      continue;
    }
    const inline = element.getAttribute('style');
    const bold =
      inline &&
      /(?:^|;)\s*font-weight:\s*(?:bold|bolder|[6-9]00)\s*(?:;|$)/i.test(
        inline,
      );
    const italic =
      inline &&
      /(?:^|;)\s*font-style:\s*(?:italic|oblique)\s*(?:;|$)/i.test(inline);
    if (bold || italic) {
      const mark = element.ownerDocument.createElement(bold ? 'strong' : 'em');
      const inner =
        bold && italic ? element.ownerDocument.createElement('em') : mark;
      if (inner !== mark) mark.append(inner);
      while (element.firstChild) inner.append(element.firstChild);
      element.append(mark);
    }
    const style = inline !== null;
    const classes = element.hasAttribute('class');
    if (
      tag === 'font' ||
      (tag === 'span' &&
        element.attributes.length === Number(style) + Number(classes))
    ) {
      const first = element.firstChild;
      if (!first || first === element.lastChild) {
        if (first) element.replaceWith(first);
        else element.remove();
      } else {
        // Move children without spreading an unbounded clipboard node list.
        const children = element.ownerDocument.createDocumentFragment();
        while (element.firstChild) children.append(element.firstChild);
        element.replaceWith(children);
      }
    } else {
      if (style) element.removeAttribute('style');
      if (classes) element.removeAttribute('class');
    }
  }
}

class ClipboardParser extends DOMParser {
  override parseSlice(dom: ParentNode, options?: ParseOptions) {
    sanitizePasteDOM(dom);
    return super.parseSlice(dom, options);
  }
}

export const cleanClipboard = Extension.create({
  name: 'cleanClipboard',
  addProseMirrorPlugins() {
    const { schema } = this.editor;
    return [
      new Plugin({
        props: {
          clipboardParser: new ClipboardParser(
            schema,
            DOMParser.fromSchema(schema).rules,
          ),
        },
      }),
    ];
  },
});
