import { Extension } from '@tiptap/core';
import { DOMParser, type ParseOptions, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

const bold = /(?:^|;)\s*font-weight:\s*(?:bold|bolder|[6-9]00)\s*(?:;|$)/i;
const italic = /(?:^|;)\s*font-style:\s*(?:italic|oblique)\s*(?:;|$)/i;

// Copies the clipboard tree without scripts, styles, classes and the font and
// bare span wrappers, keeping bold and italic inline styles as marks. Building
// a fresh tree by appending is linear; unwrapping in place removes each child
// from its parent, which costs a sibling scan per node on a wide paste.
export const sanitizePasteDOM = <T extends Node & ParentNode>(root: T): T => {
  const clean = root.cloneNode(false) as T;
  copyClean(root, clean);
  return clean;
};

const copyClean = (from: ParentNode, to: ParentNode) => {
  for (let node = from.firstChild; node; node = node.nextSibling) {
    if (node.nodeType !== Node.ELEMENT_NODE) {
      to.append(node.cloneNode(false));
      continue;
    }
    const element = node as Element;
    const tag = element.localName;
    if (tag === 'style' || tag === 'script') continue;
    const inline = element.getAttribute('style');
    const classes = element.hasAttribute('class');
    let target: ParentNode;
    if (
      tag === 'font' ||
      (tag === 'span' &&
        element.attributes.length === Number(inline !== null) + Number(classes))
    ) {
      target = to;
    } else {
      const copy = element.cloneNode(false) as Element;
      copy.removeAttribute('style');
      copy.removeAttribute('class');
      to.append(copy);
      target = copy;
    }
    const strong = inline !== null && bold.test(inline);
    const em = inline !== null && italic.test(inline);
    if (strong || em) {
      const document = element.ownerDocument;
      const mark = document.createElement(strong ? 'strong' : 'em');
      target.append(mark);
      target = mark;
      if (strong && em) {
        const inner = document.createElement('em');
        mark.append(inner);
        target = inner;
      }
    }
    copyClean(element, target);
  }
};

// The schema's own parser, cleaning the pasted DOM before it reads a slice.
const clipboardParser = (schema: Schema) => {
  const parser = new DOMParser(schema, DOMParser.fromSchema(schema).rules);
  const parseSlice = parser.parseSlice.bind(parser);
  parser.parseSlice = (dom: ParentNode, options?: ParseOptions) =>
    parseSlice(sanitizePasteDOM(dom as Node & ParentNode), options);
  return parser;
};

export const cleanClipboard = Extension.create({
  name: 'cleanClipboard',
  addProseMirrorPlugins() {
    const { schema } = this.editor;
    return [
      new Plugin({
        props: {
          clipboardParser: clipboardParser(schema),
        },
      }),
    ];
  },
});
