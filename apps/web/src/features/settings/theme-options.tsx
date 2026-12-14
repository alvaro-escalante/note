import { useState } from 'react';
import { t } from '../../shared/i18n/i18n.js';
import { readTheme, themes, type Theme } from './theme.js';

const names = { system: 'System', light: 'Light', dark: 'Dark' } as const;

/** Settings > Appearance: System, Light or Dark. */
export const ThemeOptions = ({
  onChange,
}: {
  onChange: (theme: Theme) => void;
}) => {
  const [current, setCurrent] = useState(readTheme);
  return (
    <div
      className="note-font-options"
      role="radiogroup"
      aria-label={t('Appearance')}
    >
      {themes.map((theme) => (
        <label key={theme} className="note-font-option">
          <input
            type="radio"
            name="theme"
            className="sr-only"
            checked={current === theme}
            onChange={() => {
              setCurrent(theme);
              onChange(theme);
            }}
          />
          {t(names[theme])}
        </label>
      ))}
    </div>
  );
};
