import { Palette } from 'lucide-react';
import { useState } from 'react';

/** Accent colour preference. Per device, applied before first render. */
const key = 'notex:accent';
const hex = /^#[0-9a-f]{6}$/i;

export const accentPresets = [
  { name: 'Gold', color: null },
  { name: 'Blue', color: '#2f7ae5' },
  { name: 'Teal', color: '#1f9e95' },
  { name: 'Green', color: '#3c9a4a' },
  { name: 'Purple', color: '#8a5cd6' },
  { name: 'Pink', color: '#d6488f' },
  { name: 'Red', color: '#d6453b' },
  { name: 'Graphite', color: '#7d7a76' },
] as const;

export function readAccent(): string | null {
  try {
    const stored = localStorage.getItem(key);
    return stored && hex.test(stored) ? stored.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** `null` restores the built-in gold palette exactly. */
export function applyAccent(color: string | null) {
  const root = document.documentElement;
  if (color && hex.test(color)) {
    root.style.setProperty('--accent-base', color);
    root.dataset.accent = '';
  } else {
    root.style.removeProperty('--accent-base');
    delete root.dataset.accent;
  }
}

export function saveAccent(color: string | null) {
  applyAccent(color);
  try {
    if (color) localStorage.setItem(key, color.toLowerCase());
    else localStorage.removeItem(key);
  } catch {
    // Storage unavailable: the colour still applies for this session.
  }
}

export function AccentSetting() {
  const [accent, setAccent] = useState(readAccent);
  const choose = (color: string | null) => {
    setAccent(color);
    saveAccent(color);
  };
  const custom = !!accent && !accentPresets.some((p) => p.color === accent);
  return (
    <fieldset className="accent-setting">
      <legend>
        <Palette aria-hidden="true" />
        Accent colour
      </legend>
      <div className="accent-swatches">
        {accentPresets.map((preset) => (
          <label
            key={preset.name}
            className="accent-swatch"
            title={preset.name}
            style={{ color: preset.color ?? '#c48a14' }}
          >
            <input
              type="radio"
              name="accent"
              className="sr-only"
              checked={accent === preset.color}
              onChange={() => choose(preset.color)}
            />
            <span className="sr-only">{preset.name}</span>
          </label>
        ))}
        <label
          className="accent-swatch accent-custom"
          title="Custom colour"
          data-checked={custom || undefined}
          style={custom ? { color: accent } : undefined}
        >
          <span className="sr-only">Custom colour</span>
          <input
            type="color"
            value={accent ?? '#a56d00'}
            onChange={(event) => choose(event.target.value)}
          />
        </label>
      </div>
    </fieldset>
  );
}
