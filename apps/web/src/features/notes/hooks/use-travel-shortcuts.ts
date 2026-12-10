import { useEffect, useRef } from 'react';

/** Back and Forward with Cmd+[ / Cmd+] and a mouse's side buttons. */
export const useTravelShortcuts = (travel: (by: -1 | 1) => void) => {
  const travelRef = useRef(travel);
  travelRef.current = travel;
  useEffect(() => {
    const keys: Record<string, -1 | 1> = {
      '[': -1,
      ']': 1,
      BracketLeft: -1,
      BracketRight: 1,
    };
    const buttons: Record<number, -1 | 1> = { 3: -1, 4: 1 };
    const onKey = (event: KeyboardEvent) => {
      if (
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing
      )
        return;
      const by = keys[event.key] ?? keys[event.code];
      if (!by) return;
      event.preventDefault();
      travelRef.current(by);
    };
    const onMouse = (event: MouseEvent) => {
      const by = buttons[event.button];
      if (!by) return;
      event.preventDefault();
      travelRef.current(by);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, []);
};
