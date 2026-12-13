import { describe, expect, it } from 'vitest';
import {
  accentPresets,
  goldAccent,
  saveAccent,
} from '../../settings/accent.js';
import {
  clampedRowMix,
  contrast,
  defaultRowAccent,
  minPreviewContrast,
  minTitleContrast,
  mixOklch,
  rowTint,
  selectedRowColors,
} from './row-tint.js';

const accents = accentPresets.map((p) =>
  p.color === goldAccent ? defaultRowAccent : p.color,
);

describe('selected note row tint', () => {
  for (const mode of ['dark', 'light'] as const)
    it(`keeps title 7:1 and preview 4.5:1 for every preset in ${mode} mode`, () => {
      const tint = rowTint[mode];
      for (const accent of accents) {
        const mix = clampedRowMix(accent, mode);
        // Every preset fits at the nominal mix; nothing is clamped.
        expect(mix, accent).toBe(tint.mix);
        const background = mixOklch(accent, mix, tint.background);
        expect(contrast(tint.title, background)).toBeGreaterThanOrEqual(
          minTitleContrast,
        );
        expect(contrast(tint.preview, background)).toBeGreaterThanOrEqual(
          minPreviewContrast,
        );
      }
    });

  it('clamps the mix for a custom colour that would fail', () => {
    const mix = clampedRowMix('#ffffff', 'dark');
    expect(mix).toBeLessThan(rowTint.dark.mix);
    const background = mixOklch('#ffffff', mix, rowTint.dark.background);
    expect(contrast('#ffffff', background)).toBeGreaterThanOrEqual(7);
  });

  it('keeps the accent hue over a grey base, like CSS color-mix', () => {
    const [r, g, b] = mixOklch('#2f7ae5', 18, '#252525');
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
    const [lr, , lb] = mixOklch('#d6453b', 14, '#ffffff');
    expect(lr).toBeGreaterThan(lb);
    const same = mixOklch('#2f7ae5', 0, '#252525').map((c) =>
      Math.round(c * 255),
    );
    expect(same).toEqual([0x25, 0x25, 0x25]);
  });

  it('updates the mix live when the System accent changes', () => {
    const root = document.documentElement;
    saveAccent('#2f7ae5', 'system');
    const blue = root.style.getPropertyValue('--note-row-selected-dark');
    expect(blue).toBe(selectedRowColors('#2f7ae5').dark);
    saveAccent('#d6453b', 'system');
    expect(root.style.getPropertyValue('--note-row-selected-dark')).not.toBe(
      blue,
    );
    expect(root.style.getPropertyValue('--note-row-selected-light')).toBe(
      selectedRowColors('#d6453b').light,
    );
    saveAccent(null, 'system');
  });
});
