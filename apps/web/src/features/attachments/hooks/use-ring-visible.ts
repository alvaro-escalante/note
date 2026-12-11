import { useEffect, useState } from 'react';
import { RING_DELAY_MS, type UploadProgress } from '../upload/progress.js';

// The ring is only worth showing for uploads that are not instant.
export const useRingVisible = (progress?: UploadProgress) => {
  const startedAt = progress?.startedAt;
  const elapsed = () =>
    startedAt !== undefined && Date.now() - startedAt > RING_DELAY_MS;
  const [visible, setVisible] = useState(elapsed);
  useEffect(() => {
    if (startedAt === undefined) return setVisible(false);
    const remaining = RING_DELAY_MS - (Date.now() - startedAt);
    if (remaining < 0) return setVisible(true);
    setVisible(false);
    const timer = setTimeout(() => setVisible(true), remaining + 1);
    return () => clearTimeout(timer);
  }, [startedAt]);
  return visible;
};
