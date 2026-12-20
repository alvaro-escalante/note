import { List, ListMinus, ListOrdered, Table } from 'lucide-react';
import type { ReactNode } from 'react';
import { t } from '../../../shared/i18n/i18n.js';
import { ChecklistIcon } from './toolbar-icons.js';
import type { formatCommands, formatState } from './format-commands.js';

export type ListKind = 'checklist' | 'bullet' | 'number' | 'dash' | 'table';

export const listKinds: ListKind[] = [
  'checklist',
  'bullet',
  'number',
  'dash',
  'table',
];

export const isListKind = (value: unknown): value is ListKind =>
  listKinds.includes(value as ListKind);

type Format = ReturnType<typeof formatCommands>;
type Formatting = ReturnType<typeof formatState> | null | undefined;

/** The label, glyph, command and pressed state of each list or table kind. */
export const listKind = (
  kind: ListKind,
  format: Format,
  insertTable: () => boolean,
  formatting: Formatting,
): {
  label: string;
  icon: ReactNode;
  run: () => boolean;
  pressed: boolean;
} => {
  const active = formatting?.active;
  switch (kind) {
    case 'checklist':
      return {
        label: t('Checklist'),
        icon: <ChecklistIcon />,
        run: format.taskList,
        pressed: !!active?.taskList,
      };
    case 'bullet':
      return {
        label: t('Bulleted List'),
        icon: <List aria-hidden="true" />,
        run: format.bulletList,
        pressed: !!active?.bulletList,
      };
    case 'number':
      return {
        label: t('Numbered List'),
        icon: <ListOrdered aria-hidden="true" />,
        run: format.orderedList,
        pressed: !!active?.orderedList,
      };
    case 'dash':
      return {
        label: t('Dashed List'),
        icon: <ListMinus aria-hidden="true" />,
        run: format.dashedList,
        pressed: !!active?.dashedList,
      };
    default:
      return {
        label: t('Table'),
        icon: <Table aria-hidden="true" />,
        run: insertTable,
        pressed: false,
      };
  }
};
