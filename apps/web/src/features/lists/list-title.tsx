import { useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n/i18n.js';

export const ListTitle = ({
  title,
  readOnly,
  autoFocus,
  save,
  start,
}: {
  title: string;
  readOnly: boolean;
  autoFocus?: boolean;
  save: (title: string) => unknown;
  start: () => void;
}) => {
  const [value, setValue] = useState(title);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setValue(title);
  }, [title]);
  // Leaving the list while typing its name (the phone's back gesture) gives
  // no blur: save it as the field goes away.
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, save });
  latest.current = { value, save };
  useEffect(() => {
    const input = field.current;
    return () => {
      setTimeout(() => {
        if (!focused.current || !input || input.isConnected) return;
        focused.current = false;
        latest.current.save(latest.current.value.trim());
      });
    };
  }, []);
  return (
    <input
      ref={field}
      className="list-view-title"
      aria-label={t('List name')}
      placeholder={t('New List')}
      value={value}
      readOnly={readOnly}
      autoFocus={autoFocus}
      maxLength={200}
      onFocus={() => (focused.current = true)}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        focused.current = false;
        save(value.trim());
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        save(value.trim());
        start();
      }}
    />
  );
};
