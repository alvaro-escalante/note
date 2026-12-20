import type { ChainedCommands, Editor } from '@tiptap/core';

/**
 * Text formatting shared by the "Aa" popover and the editor's right-click
 * menu: one source for what is active, what applies and how to apply it.
 */

export const textStyles = [
  ['Title', 1],
  ['Heading', 2],
  ['Subheading', 3],
  ['Small heading', 4],
  ['Body', null],
] as const;
export type TextStyle = (typeof textStyles)[number][0];

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Shows a Tiptap key binding the way the platform writes it. */
export const shortcutLabel = (binding: string, mac = isMac) => {
  const parts = binding.split('-');
  const key = parts.pop()!.toUpperCase();
  if (!mac)
    return [...parts.map((part) => (part === 'Mod' ? 'Ctrl' : part)), key].join(
      '+',
    );
  // macOS order: Control, Option, Shift, Command.
  const glyphs = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘' } as const;
  return (
    (['Ctrl', 'Alt', 'Shift', 'Mod'] as const)
      .filter((part) => parts.includes(part))
      .map((part) => glyphs[part])
      .join('') + key
  );
};

/**
 * The desktop app owns its keyboard, so text styles there are Cmd+number.
 * Browsers keep Option+Cmd+number: plain Cmd+number switches their tabs.
 */
export const appStyleKeys =
  typeof window !== 'undefined' &&
  !!(window as { notexDesktop?: unknown }).notexDesktop;

/** The key bindings the editor's extensions already register. */
export const formatShortcuts = {
  bold: 'Mod-b',
  italic: 'Mod-i',
  underline: 'Mod-u',
  strike: 'Mod-Shift-s',
  code: 'Mod-e',
  Title: appStyleKeys ? 'Mod-1' : 'Mod-Alt-1',
  Heading: appStyleKeys ? 'Mod-2' : 'Mod-Alt-2',
  Subheading: appStyleKeys ? 'Mod-3' : 'Mod-Alt-3',
  'Small heading': appStyleKeys ? 'Mod-4' : 'Mod-Alt-4',
  Body: appStyleKeys ? 'Mod-0' : 'Mod-Alt-0',
  bulletList: 'Mod-Shift-8',
  orderedList: 'Mod-Shift-7',
  taskList: 'Mod-Shift-9',
  blockquote: 'Mod-Shift-b',
  // Plain Cmd+R reloads a browser page, so the web takes Option+Cmd+R.
  rule: appStyleKeys ? 'Mod-r' : 'Mod-Alt-r',
} as const;

export const formatState = (editor: Editor) => {
  const style = textStyles.find(([, level]) =>
    level
      ? editor.isActive('heading', { level })
      : editor.isActive('paragraph', { monostyled: false }),
  )?.[0];
  const bullet = editor.isActive('bulletList');
  const dashed = bullet && editor.getAttributes('bulletList').dashed === true;
  return {
    style,
    monostyled: editor.isActive('paragraph', { monostyled: true }),
    active: {
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      copyable: editor.isActive('copyable'),
      link: editor.isActive('link'),
      bulletList: bullet && !dashed,
      dashedList: dashed,
      orderedList: editor.isActive('orderedList'),
      taskList: editor.isActive('taskList'),
      blockquote: editor.isActive('blockquote'),
    },
  };
};

/**
 * Which commands apply to the current selection. Dry-runs commands, so it is
 * computed when a menu opens, never per keystroke.
 */
export const formatAvailability = (editor: Editor) => {
  const editable = editor.isEditable;
  const inCode = editor.isActive('codeBlock');
  const { $from } = editor.state.selection;
  const link = editor.state.schema.marks.link;
  const can = editor.can();
  const blocks = editable && !inCode;
  return {
    bold: editable && can.toggleBold(),
    italic: editable && can.toggleItalic(),
    underline: editable && can.toggleUnderline(),
    strike: editable && can.toggleStrike(),
    code: editable && can.toggleCode(),
    copyable: editable && can.toggleMark('copyable'),
    link: blocks && !!link && $from.parent.type.allowsMarkType(link),
    blocks,
    bulletList: blocks && can.toggleBulletList(),
    orderedList: blocks && can.toggleOrderedList(),
    taskList: blocks && can.toggleTaskList(),
    blockquote: blocks && can.toggleBlockquote(),
    clear: blocks,
  };
};
export type FormatState = ReturnType<typeof formatState>;

/**
 * Formatting commands. `chain` decides focus: the popover keeps focus in
 * itself, the context menu returns it to the editor.
 */
export const formatCommands = (
  editor: Editor,
  chain: () => ChainedCommands = () => editor.chain().focus(),
) => {
  // Block styles apply to the selected lines, not the whole paragraph. The
  // split runs as its own step: Tiptap's block commands (clearNodes) read the
  // pre-chain document, so they break on positions an earlier step moved.
  const blockChain = () => {
    editor.commands.isolateLines();
    return chain();
  };
  // Monostyled lines and inline code are one or the other: a Monostyled
  // line drops its inline code, and inline code first makes the line plain.
  const paragraph = (monostyled: boolean) =>
    blockChain()
      .setParagraph()
      .updateAttributes('paragraph', { monostyled })
      .command(({ tr }) => {
        const code = tr.doc.type.schema.marks.code;
        const { $from, $to } = tr.selection;
        if (monostyled && code && $from.sameParent($to))
          tr.removeMark($from.start(), $from.end(), code);
        return true;
      })
      .run();
  const code = () =>
    editor.isActive('paragraph', { monostyled: true })
      ? blockChain()
          .updateAttributes('paragraph', { monostyled: false })
          .toggleCode()
          .run()
      : chain().toggleCode().run();
  return {
    blockChain,
    bold: () => chain().toggleBold().run(),
    italic: () => chain().toggleItalic().run(),
    underline: () => chain().toggleUnderline().run(),
    strike: () => chain().toggleStrike().run(),
    code,
    copyable: () => chain().toggleCopyable().run(),
    style: (level: 1 | 2 | 3 | 4 | null) =>
      level ? blockChain().setHeading({ level }).run() : paragraph(false),
    monostyled: (on: boolean) => paragraph(on),
    bulletList: () =>
      blockChain()
        .toggleBulletList()
        .updateAttributes('bulletList', { dashed: false })
        .run(),
    dashedList: () =>
      blockChain()
        .toggleBulletList()
        .updateAttributes('bulletList', { dashed: true })
        .run(),
    orderedList: () => blockChain().toggleOrderedList().run(),
    taskList: () => blockChain().toggleTaskList().run(),
    blockquote: () => blockChain().toggleBlockquote().run(),
    // Only the caret's line (or the selected lines) becomes code. On a blank
    // line that is a new, empty code block there; the lines above stay text.
    codeBlock: () =>
      editor.isActive('codeBlock')
        ? chain().toggleNode('codeBlock', 'paragraph').run()
        : blockChain().toggleNode('codeBlock', 'paragraph').run(),
    clear: () =>
      blockChain()
        .unsetAllMarks()
        .clearNodes()
        .updateAttributes('paragraph', { monostyled: false })
        .run(),
  };
};
