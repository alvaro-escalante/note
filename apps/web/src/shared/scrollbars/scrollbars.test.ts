import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealScrollbarsWhileScrolling } from './scrollbars.js';
import { styles } from '../../../test/styles.js';

let stop: () => void = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0);
    return 1;
  });
  stop = revealScrollbarsWhileScrolling();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const scroller = () => {
  const element = document.createElement('div');
  document.body.append(element);
  Object.defineProperties(element, {
    clientHeight: { value: 200 },
    scrollHeight: { value: 800 },
    clientWidth: { value: 300 },
    scrollWidth: { value: 300 },
  });
  element.getBoundingClientRect = () =>
    ({ top: 10, left: 20, right: 320, bottom: 210 }) as DOMRect;
  return element;
};

describe('overlay scrollbars', () => {
  it('hides the native scrollbars outside the phone app', () => {
    expect(styles).toMatch(
      /:root:not\(\.mobile-shell\) \* \{\s*scrollbar-width: none;/,
    );
    expect(styles).not.toMatch(/scrollbar-width: thin/);
  });

  it('shows a slim thumb only while an element scrolls', () => {
    const element = scroller();
    element.scrollTop = 300;
    element.dispatchEvent(new Event('scroll'));
    const layer = document.querySelector('.scroll-thumbs')!;
    const thumb = layer.querySelector<HTMLElement>('.scroll-thumb-y')!;
    expect(layer.hasAttribute('data-visible')).toBe(true);
    expect(thumb.hasAttribute('data-shown')).toBe(true);
    expect(thumb.style.height).toBe('50px');
    // Nothing to scroll sideways: no horizontal thumb.
    expect(
      layer.querySelector('.scroll-thumb-x')!.hasAttribute('data-shown'),
    ).toBe(false);
    vi.advanceTimersByTime(900);
    expect(layer.hasAttribute('data-visible')).toBe(false);
  });

  it('scrolls the element when its thumb is dragged', () => {
    const element = scroller();
    element.dispatchEvent(new Event('scroll'));
    const thumb = document.querySelector<HTMLElement>('.scroll-thumb-y')!;
    const pointer = (type: string, clientY: number) => {
      const event = new MouseEvent(type, { clientY, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      thumb.dispatchEvent(event);
    };
    pointer('pointerdown', 100);
    pointer('pointermove', 110);
    // 600px of scroll over 146px of track.
    expect(element.scrollTop).toBeCloseTo(10 * (600 / 146), 0);
    pointer('pointerup', 110);
  });
});
