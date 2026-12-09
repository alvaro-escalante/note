/**
 * The app is laid out for the 2560-point-wide screen where 16px text looks
 * right. On a narrower screen (a 1920x1080 monitor) the same layout looks far
 * too large, so the window zooms out in step with the screen it is on.
 */
export const referenceWidth = 2560;
export const minZoom = 0.75;
export const maxZoom = 1;

/** The zoom factor for a window on a display this many points wide. */
export function displayZoom(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return maxZoom;
  const zoom = Math.round((width / referenceWidth) * 100) / 100;
  return Math.min(maxZoom, Math.max(minZoom, zoom));
}
