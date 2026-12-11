import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { shortcutLabel } from './format-commands.js';
import { FormatShortcut } from './toolbar-buttons.js';

// Toolbar and format popover buttons. They keep the editor's selection:
// mousedown does not take focus.

const withShortcut = (label: string, shortcut?: string) =>
  shortcut ? `${label} (${shortcutLabel(shortcut)})` : label;

export const command = (
  label: string,
  run: () => boolean,
  icon?: ReactNode,
) => (
  <button
    type="button"
    key={label}
    className={icon ? 'toolbar-icon' : undefined}
    title={icon ? label : undefined}
    aria-label={label}
    onMouseDown={(event) => event.preventDefault()}
    onClick={run}
  >
    {icon ?? label}
  </button>
);
export const formatItem = (
  label: string,
  pressed: boolean | undefined,
  run: () => boolean,
  icon?: ReactNode,
  shortcut?: string,
) => (
  <button
    type="button"
    key={label}
    aria-label={label}
    title={icon ? withShortcut(label, shortcut) : undefined}
    aria-pressed={!!pressed}
    onMouseDown={(event) => event.preventDefault()}
    onClick={run}
  >
    {icon ?? label}
  </button>
);
export const blockItem = (
  label: string,
  marker: ReactNode,
  pressed: boolean | undefined,
  run: () => boolean,
  shortcut?: string,
) => (
  <button
    type="button"
    key={label}
    aria-label={label}
    aria-pressed={!!pressed}
    onMouseDown={(event) => event.preventDefault()}
    onClick={run}
  >
    {pressed && <Check aria-hidden="true" />}
    <span>
      <span className="format-marker" aria-hidden="true">
        {marker}
      </span>
      {label}
    </span>
    {shortcut && <FormatShortcut binding={shortcut} />}
  </button>
);
// A table command closes the format popover: the table it changes is
// under the popover on small screens.
export const tableItem = (
  label: string,
  marker: ReactNode,
  run: () => boolean,
) => (
  <button
    type="button"
    key={label}
    onMouseDown={(event) => event.preventDefault()}
    onClick={(event) => {
      event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.();
      run();
    }}
  >
    <span>
      <span className="format-marker" aria-hidden="true">
        {marker}
      </span>
      {label}
    </span>
  </button>
);
