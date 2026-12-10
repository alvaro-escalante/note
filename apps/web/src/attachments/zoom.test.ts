import { describe, expect, it } from 'vitest';
import { clampZoom, MAX_ZOOM, pinchZoom } from './zoom.js';

const none = { scale: 1, x: 0, y: 0 };
const origin = { x: 100, y: 100 };

describe('image preview zoom', () => {
  it('scales by how far the fingers spread, around their midpoint', () => {
    const zoom = pinchZoom(
      none,
      [
        { x: 90, y: 100 },
        { x: 110, y: 100 },
      ],
      [
        { x: 80, y: 100 },
        { x: 120, y: 100 },
      ],
      origin,
    );
    expect(zoom).toEqual({ scale: 2, x: 0, y: 0 });
    // Off centre, the point under the fingers stays put.
    const off = pinchZoom(
      none,
      [
        { x: 140, y: 100 },
        { x: 160, y: 100 },
      ],
      [
        { x: 130, y: 100 },
        { x: 170, y: 100 },
      ],
      origin,
    );
    expect(off).toEqual({ scale: 2, x: -50, y: 0 });
  });

  it('pans with one finger and never zooms out past fit or in past the cap', () => {
    const zoomed = { scale: 2, x: 0, y: 0 };
    expect(
      pinchZoom(zoomed, [{ x: 0, y: 0 }], [{ x: 30, y: -10 }], origin),
    ).toEqual({ scale: 2, x: 30, y: -10 });
    const pinch = (to: number) =>
      pinchZoom(
        none,
        [
          { x: 90, y: 100 },
          { x: 110, y: 100 },
        ],
        [
          { x: 100 - to, y: 100 },
          { x: 100 + to, y: 100 },
        ],
        origin,
      ).scale;
    expect(pinch(2)).toBe(1);
    expect(pinch(500)).toBe(MAX_ZOOM);
  });

  it('keeps the zoomed image edges outside the screen, centring a side that fits', () => {
    const view = { width: 200, height: 100 };
    // 200x50 image at 2x is 400x100: 100 to spare each side across, none down.
    expect(
      clampZoom({ scale: 2, x: 500, y: -500 }, view, {
        width: 200,
        height: 50,
      }),
    ).toEqual({ scale: 2, x: 100, y: 0 });
    expect(
      clampZoom({ scale: 1, x: 40, y: 40 }, view, { width: 200, height: 50 }),
    ).toEqual(none);
  });
});
