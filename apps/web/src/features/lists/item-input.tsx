import { useLayoutEffect, useRef } from 'react';

export const ItemInput = ({
  initial,
  label,
  placeholder,
  commit,
  cancel,
}: {
  initial: string;
  label: string;
  placeholder?: string;
  commit: (text: string, enter: boolean) => void;
  cancel: () => void;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const latest = useRef(commit);
  latest.current = commit;
  useLayoutEffect(() => {
    const input = ref.current!;
    input.focus({ preventScroll: true });
    input.scrollIntoView?.({ block: 'nearest' });
    const end = input.value.length;
    input.setSelectionRange(end, end);
    // Leaving the list mid-item (the phone's back gesture) gives no blur:
    // keep what was typed once the field has really gone (not a StrictMode
    // re-run, which keeps it in the page).
    return () => {
      setTimeout(() => {
        if (done.current || input.isConnected) return;
        done.current = true;
        latest.current(input.value, false);
      });
    };
  }, []);
  return (
    <input
      ref={ref}
      className="list-item-input"
      aria-label={label}
      placeholder={placeholder}
      defaultValue={initial}
      maxLength={2000}
      enterKeyHint="next"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          done.current = true;
          commit(event.currentTarget.value, true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          done.current = true;
          cancel();
        }
      }}
      onBlur={(event) => {
        if (done.current) return;
        done.current = true;
        commit(event.currentTarget.value, false);
      }}
    />
  );
};
