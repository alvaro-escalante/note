/**
 * Selected note row colour, derived from the System accent:
 *   dark:  color-mix(in oklch, accent 18%, list background)
 *   light: color-mix(in oklch, accent 14%, white)
 * The mix is lowered (clamped) until the title keeps 7:1 contrast and the
 * preview 4.5:1. Runs only when the accent changes, never per keystroke.
 */

type Rgb = [number, number, number];

/** The built-in gold, as shown on the Settings swatch. */
export const defaultRowAccent = '#c48a14';

export const rowTint = {
  dark: {
    mix: 18,
    background: '#252525', // --list
    title: '#ffffff',
    preview: '#b6b0a9', // --muted
  },
  light: {
    mix: 14,
    background: '#ffffff',
    title: '#242323', // --ink
    preview: '#64615d', // --muted
  },
} as const;

export const minTitleContrast = 7;
export const minPreviewContrast = 4.5;

const parse = (hex: string): Rgb => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(
    (channel) => channel / 255,
  ) as Rgb;
};
const toLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const fromLinear = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

const toOklch = (hex: string): [number, number, number] => {
  const [r, g, b] = parse(hex).map(toLinear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
};

const fromOklch = ([L, C, h]: [number, number, number]): Rgb => {
  const A = C * Math.cos(h);
  const B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, fromLinear(c)))) as Rgb;
};

/**
 * CSS `color-mix(in oklch, accent p%, base)`. A grey base has no hue, so the
 * accent's hue carries through, as in the browser.
 */
export const mixOklch = (
  accent: string,
  percent: number,
  base: string,
): Rgb => {
  const a = toOklch(accent);
  const b = toOklch(base);
  const t = percent / 100;
  const achromatic = (c: number) => c < 1e-4;
  let hue = a[2];
  if (!achromatic(a[1]) && !achromatic(b[1])) {
    let delta = b[2] - a[2];
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    hue = a[2] + delta * (1 - t);
  } else if (achromatic(a[1])) hue = b[2];
  return fromOklch([a[0] * t + b[0] * (1 - t), a[1] * t + b[1] * (1 - t), hue]);
};

const luminance = ([r, g, b]: Rgb) =>
  0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

export const contrast = (one: Rgb | string, two: Rgb | string) => {
  const [a, b] = [one, two].map((c) =>
    luminance(typeof c === 'string' ? parse(c) : c),
  ) as [number, number];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

/** The largest mix up to the nominal one that keeps both contrasts. */
export const clampedRowMix = (accent: string, mode: 'dark' | 'light') => {
  const tint = rowTint[mode];
  for (let mix = tint.mix; mix > 0; mix--) {
    const background = mixOklch(accent, mix, tint.background);
    if (
      contrast(tint.title, background) >= minTitleContrast &&
      contrast(tint.preview, background) >= minPreviewContrast
    )
      return mix;
  }
  return 0;
};

const css = ([r, g, b]: Rgb) =>
  `rgb(${[r, g, b].map((c) => Math.round(c * 255)).join(' ')})`;

/**
 * The selected row colours for both modes, as CSS. Computed here rather than
 * with CSS color-mix so a grey base keeps the accent's hue in every engine.
 */
export const selectedRowColors = (accent: string) => {
  const color = (mode: 'dark' | 'light') =>
    css(
      mixOklch(accent, clampedRowMix(accent, mode), rowTint[mode].background),
    );
  return { dark: color('dark'), light: color('light') };
};
