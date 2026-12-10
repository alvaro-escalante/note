import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { LockPasswordInput } from './password-input.js';

const Field = ({ create }: { create?: boolean }) => {
  const [value, setValue] = useState('');
  return (
    <LockPasswordInput
      create={create}
      label="Password"
      value={value}
      onChange={setValue}
    />
  );
};

afterEach(cleanup);

describe('LockPasswordInput', () => {
  it('mounts empty and read-only until the person uses it', () => {
    render(<Field />);
    const field = screen.getByLabelText<HTMLInputElement>('Password');
    expect(field.value).toBe('');
    expect(field.readOnly).toBe(true);
    expect(field.autocomplete).toBe('off');
    expect(field.name).toMatch(/^note-lock-key-/);
    fireEvent.pointerDown(field);
    expect(field.readOnly).toBe(false);
  });

  it('asks for a new password when creating one', () => {
    render(<Field create />);
    const field = screen.getByLabelText<HTMLInputElement>('Password');
    expect(field.autocomplete).toBe('new-password');
    expect(field.name).toMatch(/^note-lock-new-/);
  });
});
