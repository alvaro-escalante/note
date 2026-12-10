export const readNoteLocks = (key: string): Set<string> => {
  const raw = localStorage.getItem(key);
  if (!raw) return new Set();
  const ids: unknown = JSON.parse(raw);
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
    throw new Error('Invalid note lock preferences.');
  return new Set(ids);
};
