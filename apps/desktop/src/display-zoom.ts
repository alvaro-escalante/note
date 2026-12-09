/**
 * The app is laid out for the 2560-point-wide screen where 16px text looks
 * right. On a narrower screen (a 1920x1080 monitor) the same layout looks far
 * too large, so the window zooms out in step with the screen it is on. The
 * long side is measured, so a screen turned to portrait scales the same.
 */
export const referenceWidth = 2560;
export const minZoom = 0.85;
export const maxZoom = 1;

/**
 * The zoom factor for a window on a display of this size, in points, going
 * no lower than smallest.
 */
export function displayZoom(
  { width, height }: { width: number; height: number },
  smallest = minZoom,
): number {
  const long = Math.max(width, height);
  if (!Number.isFinite(long) || long <= 0) return maxZoom;
  const zoom = Math.round((long / referenceWidth) * 100) / 100;
  return Math.min(maxZoom, Math.max(smallest, zoom));
}
