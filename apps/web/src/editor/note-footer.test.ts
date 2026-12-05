import { describe, expect, it } from 'vitest';
import { editedLabel } from './note-footer.js';

describe('editedLabel', () => {
  it('uses DD/MM/YY @HH:mm in local time', () => {
    expect(editedLabel(new Date(2026, 11, 1, 20, 25))).toBe(
      'Edited 01/12/26 @20:25',
    );
    expect(editedLabel(new Date(2027, 0, 9, 7, 5))).toBe(
      'Edited 09/01/27 @07:05',
    );
  });
});
