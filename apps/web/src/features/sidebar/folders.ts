import { type Folder } from '../../data/repository.js';

export const findFolder = (
  folders: Folder[],
  id: string,
): Folder | undefined => {
  for (const folder of folders) {
    if (folder.id === id) return folder;
    const child = findFolder(folder.children, id);
    if (child) return child;
  }
};

export const flattenFolders = (
  folders: Folder[],
  depth = 0,
): { folder: Folder; depth: number }[] =>
  folders.flatMap((folder) => [
    { folder, depth },
    ...flattenFolders(folder.children, depth + 1),
  ]);

/** These folders and everything under them, children before parents. */
export const deepestFirst = (folders: Folder[]): Folder[] =>
  folders.flatMap((folder) => [...deepestFirst(folder.children), folder]);
