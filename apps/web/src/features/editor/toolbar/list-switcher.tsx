import type { Editor } from '@tiptap/react';
import type { FocusEvent } from 'react';
import { t } from '../../../shared/i18n/i18n.js';
import type { formatCommands, formatState } from './format-commands.js';
import { useListSwitcher } from './hooks/use-list-switcher.js';
import { listKind, listKinds } from './list-kinds.js';

/**
 * The checklist button. Hover or focus it and it expands, with an animation,
 * to bullets, numbers, dashes, a table and the checklist; picking one applies
 * it. Closed again, the button shows the last pick, and a plain click applies
 * that. Without hover (touch) every kind shows all the time.
 */
export const ListSwitcher = ({
  editor,
  format,
  formatting,
}: {
  editor: Editor;
  format: ReturnType<typeof formatCommands>;
  formatting: ReturnType<typeof formatState> | null | undefined;
}) => {
  const { last, shown, open, setOpen, choose } = useListSwitcher();
  const canHover = window.matchMedia?.('(hover: hover)').matches ?? true;
  const insertTable = () =>
    editor
      .chain()
      .focus()
      .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
      .run();
  const ordered = [shown, ...listKinds.filter((kind) => kind !== shown)];
  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  };
  return (
    <div
      className="list-switcher"
      role="group"
      aria-label={t('Lists and tables')}
      data-open={open || undefined}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={leave}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      {ordered.map((kind, index) => {
        const item = listKind(kind, format, insertTable, formatting);
        return (
          <button
            key={kind}
            type="button"
            className="toolbar-icon"
            data-extra={index > 0 || undefined}
            data-last={kind === last || undefined}
            aria-label={item.label}
            title={item.label}
            aria-pressed={item.pressed}
            inert={canHover && index > 0 && !open}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              choose(kind);
              item.run();
            }}
          >
            {item.icon}
          </button>
        );
      })}
    </div>
  );
};
