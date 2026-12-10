import { z } from 'zod';
import { id, instant, manualPosition, reorder } from './rest.js';

// Lists (to-dos): a titled list in a folder, and its items. Each item syncs on
// its own, so ticking one on a phone never overwrites an edit to another.
const atLeastOne = (value: object) => Object.keys(value).length > 0;

export const listTitle = z.string().trim().max(200);
export const listCreate = z.strictObject({
  folderId: id.nullable(),
  title: listTitle,
  pinned: z.boolean().optional(),
  position: manualPosition.optional(),
});
export const listUpdate = listCreate
  .partial()
  .refine(atLeastOne, 'Supply at least one change');

export const listItemText = z.string().max(2000);
export const listItemCreate = z.strictObject({
  listId: id,
  text: listItemText,
  position: reorder.shape.position,
  // When the item was ticked; null while it is still open.
  doneAt: instant.nullable().optional(),
});
export const listItemUpdate = listItemCreate
  .omit({ listId: true })
  .partial()
  .refine(atLeastOne, 'Supply at least one change');

export type ListCreate = z.input<typeof listCreate>;
export type ListUpdate = z.input<typeof listUpdate>;
export type ListItemCreate = z.input<typeof listItemCreate>;
export type ListItemUpdate = z.input<typeof listItemUpdate>;
