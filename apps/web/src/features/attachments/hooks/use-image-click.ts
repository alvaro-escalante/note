import { useEffect, useRef } from 'react';

/** Calls open when the image itself is clicked or tapped, not its buttons.
 * A drag that moves the image never fires a click. */
export const useImageClick = (open: (() => void) | undefined) => {
  const ref = useRef<HTMLSpanElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const click = (event: MouseEvent) => {
      const target = event.target as Element | null;
      // Cmd-click (Ctrl elsewhere) is for moving the image, not viewing it.
      if (
        !openRef.current ||
        event.metaKey ||
        event.ctrlKey ||
        target?.closest('.attachment-image-actions')
      )
        return;
      openRef.current();
    };
    element.addEventListener('click', click);
    return () => element.removeEventListener('click', click);
  }, []);
  return ref;
};
