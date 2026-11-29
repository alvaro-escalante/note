// Scrollbars stay invisible until their element scrolls, then fade out
// shortly after it stops (styles.css keys off data-scrolling).
const IDLE_MS = 900;

export function revealScrollbarsWhileScrolling(root: Document = document) {
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  const onScroll = (event: Event) => {
    const element =
      event.target instanceof Element
        ? event.target
        : event.target === root
          ? root.documentElement
          : null;
    if (!element) return;
    clearTimeout(timers.get(element));
    if (!element.hasAttribute('data-scrolling'))
      element.setAttribute('data-scrolling', '');
    timers.set(
      element,
      setTimeout(() => element.removeAttribute('data-scrolling'), IDLE_MS),
    );
  };
  root.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => root.removeEventListener('scroll', onScroll, { capture: true });
}
