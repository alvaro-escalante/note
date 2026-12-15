import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';

export type ItemInputHandle = {
  /** As Enter does: keeps what is typed and moves on to a new item. */
  next: () => void;
};

export const ItemInput = ({
  initial,
  label,
  placeholder,
  commit,
  cancel,
  handle,
}: {
  initial: string;
  label: string;
  placeholder?: string;
  /** `erased`: Backspace on the empty field removed the item. */
  commit: (text: string, enter: boolean, erased?: boolean) => void;
  cancel: () => void;
  handle?: Ref<ItemInputHandle>;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const latest = useRef(commit);
  latest.current = commit;
  useImperativeHandle(handle, () => ({
    next: () => {
      const input = ref.current!;
      // Also brings back a phone keyboard that was put away.
      input.focus();
      if (!input.value.trim()) return;
      done.current = true;
      latest.current(input.value, true);
    },
  }));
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
        } else if (
          // Backspace with no text left removes the item: committing nothing
          // deletes a saved one and drops a new one. A held key stops once
          // the text is gone, so erasing a word keeps the row.
          event.key === 'Backspace' &&
          !event.currentTarget.value &&
          !event.repeat
        ) {
          event.preventDefault();
          done.current = true;
          commit('', false, true);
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
