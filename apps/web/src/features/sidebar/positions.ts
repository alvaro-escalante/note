import { reorder } from '@note/shared';
import type { Folder } from '../../data/repository.js';

export type Placement = Pick<Folder, 'parentId' | 'sectionId'>;

export type Positioned = Pick<Folder, 'id' | 'position'>;

export const maxPosition = reorder.shape.position.maxValue ?? 2_147_483_647;

export const step = 10;

export const unsectioned = { sectionId: null, parentId: null };

export const placementOf = ({ sectionId, parentId }: Folder): Placement => ({
  sectionId,
  parentId,
});

export const samePlacement = (a: Placement, b: Placement) =>
  a.sectionId === b.sectionId && a.parentId === b.parentId;

export const placementKey = ({ sectionId, parentId }: Placement) =>
  parentId ? `folder:${parentId}` : `root:${sectionId ?? ''}`;

export const sorted = <T extends Positioned>(rows: T[]) =>
  [...rows].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

export const appendPosition = (rows: Positioned[]) =>
  Math.min(maxPosition, (rows.at(-1)?.position ?? -step) + step);

export const positionUpdates = (
  rows: Positioned[],
  item: Positioned,
  index: number,
  forcePosition = false,
) => {
  const peers = rows.filter(({ id }) => id !== item.id);
  if (!forcePosition && rows.findIndex(({ id }) => id === item.id) === index)
    return [];
  const before = peers[index - 1]?.position ?? -1;
  const after = peers[index]?.position ?? maxPosition + 1;
  if (after - before > 1) {
    const position =
      index === peers.length
        ? appendPosition(peers)
        : Math.floor((before + after) / 2);
    return position === item.position ? [] : [{ id: item.id, position }];
  }
  // The API sets individual integer positions, so tight or tied positions need respacing.
  peers.splice(index, 0, item);
  return peers.flatMap(({ id, position }, i) =>
    position === i * step ? [] : [{ id, position: i * step }],
  );
};
