import { useState } from 'react';
import { defaultRowAccent, selectedRowColors } from '../notes/list/row-tint.js';
import { t } from '../../shared/i18n/i18n.js';

/**
 * Accent colour preferences. Per device, applied before first render.
 * - notes: links and checked task circles inside notes.
 * - system: the app chrome (focus rings, carets, selected options, toggles).
 * Hovers and sidebar icons are always neutral grey.
 */
export type AccentScope = 'notes' | 'system';

const scopes = {
  notes: { key: 'notex:accent', variable: '--accent-base', flag: 'accent' },
  system: {
    key: 'notex:accent-system',
    variable: '--system-accent-base',
    flag: 'systemAccent',
  },
} as const;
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

export const readAccent = (scope: AccentScope = 'notes'): string | null => {
  try {
    const stored = localStorage.getItem(scopes[scope].key);
    return stored && hex.test(stored) ? stored.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** `null` restores the built-in gold palette exactly. */
export const applyAccent = (
  color: string | null,
  scope: AccentScope = 'notes',
) => {
  const root = document.documentElement;
  const { variable, flag } = scopes[scope];
  if (color && hex.test(color)) {
    root.style.setProperty(variable, color);
    root.dataset[flag] = '';
  } else {
    root.style.removeProperty(variable);
    delete root.dataset[flag];
  }
  if (scope === 'system') {
    // Selected note row tint, clamped for contrast (row-tint.ts).
    const { dark, light } = selectedRowColors(
      color && hex.test(color) ? color : defaultRowAccent,
    );
    root.style.setProperty('--note-row-selected-dark', dark);
    root.style.setProperty('--note-row-selected-light', light);
  }
};

export const saveAccent = (
  color: string | null,
  scope: AccentScope = 'notes',
) => {
  applyAccent(color, scope);
  try {
    const { key } = scopes[scope];
    if (color) localStorage.setItem(key, color.toLowerCase());
    else localStorage.removeItem(key);
  } catch {
    // Storage unavailable: the colour still applies for this session.
  }
};

export const applyAccents = () => {
  applyAccent(readAccent('notes'), 'notes');
  applyAccent(readAccent('system'), 'system');
};

/** Settings > Accent colour: one row of swatches for a scope. */
export const AccentPicker = ({
  scope,
  label,
  hint,
}: {
  scope: AccentScope;
  label: string;
  hint?: string;
}) => {
  const [accent, setAccent] = useState(() => readAccent(scope));
  const choose = (color: string | null) => {
    setAccent(color);
    saveAccent(color, scope);
  };
  const custom = !!accent && !accentPresets.some((p) => p.color === accent);
  return (
    <div
      className="accent-row"
      role="radiogroup"
      aria-label={`${label} accent`}
    >
      <span className="accent-row-label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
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
              name={`accent-${scope}`}
              className="sr-only"
              checked={accent === preset.color}
              onChange={() => choose(preset.color)}
            />
            <span className="sr-only">{preset.name}</span>
          </label>
        ))}
        <label
          className="accent-swatch accent-custom"
          title={t('Custom colour')}
          data-checked={custom || undefined}
          style={custom ? { color: accent } : undefined}
        >
          <span className="sr-only">{t('Custom colour')}</span>
          <input
            type="color"
            value={accent ?? '#a56d00'}
            onChange={(event) => choose(event.target.value)}
          />
        </label>
      </div>
    </div>
  );
};
