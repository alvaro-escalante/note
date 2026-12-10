import { useId, useState, type Ref } from 'react';

/**
 * The lock password field. It is never prefilled: not by the browser's saved
 * passwords, a password manager or the app. It has its own name (not
 * "password"), opts out of autofill and password managers, and stays
 * read-only until the person focuses or presses it, which stops Chromium
 * filling it in. The value lives only in the caller's state.
 */
export const LockPasswordInput = ({
  value,
  onChange,
  create = false,
  label,
  placeholder = 'Password',
  disabled,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Setting a new password, rather than typing the existing one. */
  create?: boolean;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}) => {
  const id = useId();
  const [armed, setArmed] = useState(false);
  const arm = (input: HTMLInputElement) => {
    input.readOnly = false;
    setArmed(true);
  };
  return (
    <input
      ref={inputRef}
      id={`note-lock-${id}`}
      name={`note-lock-${create ? 'new' : 'key'}-${id}`}
      type="password"
      autoComplete={create ? 'new-password' : 'off'}
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      data-1p-ignore=""
      data-lpignore="true"
      data-bwignore=""
      data-form-type="other"
      readOnly={!armed}
      onFocus={(event) => arm(event.currentTarget)}
      onPointerDown={(event) => arm(event.currentTarget)}
      onKeyDown={(event) => arm(event.currentTarget)}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
};
