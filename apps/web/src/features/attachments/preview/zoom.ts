// Pinch-zoom maths for the image preview: a scale and an offset from the
// centre, in screen pixels.
export type Zoom = { scale: number; x: number; y: number };
type Point = { x: number; y: number };

export const MAX_ZOOM = 5;

const centre = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
  y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});
const spread = (points: readonly Point[]) =>
  points.length < 2
    ? 0
    : Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y);

/**
 * The zoom after fingers moved from `before` to `after` (same order), given
 * the zoom when they went down. Two fingers scale around their midpoint and
 * move it along; one finger pans.
 */
export const pinchZoom = (
  start: Zoom,
  before: readonly Point[],
  after: readonly Point[],
  origin: Point,
): Zoom => {
  if (!before.length || before.length !== after.length) return start;
  const from = centre(before);
  const to = centre(after);
  const ratio =
    before.length >= 2 && spread(before) > 0
      ? spread(after) / spread(before)
      : 1;
  const scale = Math.min(MAX_ZOOM, Math.max(1, start.scale * ratio));
  // The image point under the fingers' midpoint stays under it.
  const k = scale / start.scale;
  return {
    scale,
    x: to.x - origin.x - (from.x - origin.x - start.x) * k,
    y: to.y - origin.y - (from.y - origin.y - start.y) * k,
  };
};

type Size = { width: number; height: number };

/**
 * Keeps a zoomed image where a phone's photo viewer would: an edge never
 * comes inside the screen while the image is bigger than it, and a side
 * that still fits stays centred.
 */
export const clampZoom = (zoom: Zoom, view: Size, image: Size): Zoom => {
  const scale = Math.min(MAX_ZOOM, Math.max(1, zoom.scale));
  const maxX = Math.max(0, (image.width * scale - view.width) / 2);
  const maxY = Math.max(0, (image.height * scale - view.height) / 2);
  const clamp = (value: number, max: number) =>
    Math.min(max, Math.max(-max, value)) || 0;
  return { scale, x: clamp(zoom.x, maxX), y: clamp(zoom.y, maxY) };
};
