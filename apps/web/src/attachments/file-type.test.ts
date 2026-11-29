import { describe, expect, it } from 'vitest';
import {
  FILE_KIND_COLOR,
  fileExtension,
  fileKind,
  fileTypeLabel,
  formatFileSize,
} from './file-type.js';

describe('file type mapping', () => {
  it('maps by extension first', () => {
    expect(fileKind('a.csv')).toBe('spreadsheet');
    expect(fileKind('a.XLSX', 'application/pdf')).toBe('spreadsheet');
    expect(fileKind('a.docx')).toBe('document');
    expect(fileKind('a.key')).toBe('presentation');
    expect(fileKind('a.pdf')).toBe('pdf');
    expect(fileKind('a.7z')).toBe('archive');
    expect(fileKind('a.py')).toBe('code');
    expect(FILE_KIND_COLOR[fileKind('a.csv')]).toBe('#0F6E56');
  });

  it('falls back to MIME', () => {
    expect(fileKind('track', 'audio/mpeg')).toBe('audio');
    expect(fileKind('clip.bin', 'video/mp4')).toBe('video');
    expect(fileKind('report', 'application/pdf')).toBe('pdf');
    expect(fileKind('data', 'text/csv')).toBe('spreadsheet');
    expect(fileKind('bundle', 'application/zip')).toBe('archive');
    expect(fileKind('mystery', '')).toBe('other');
  });

  it('handles names without an extension', () => {
    expect(fileExtension('README')).toBe('');
    expect(fileExtension('.env')).toBe('');
    expect(fileExtension('a.')).toBe('');
    expect(fileTypeLabel('README', 'text/plain')).toBe('PLAIN');
    expect(fileTypeLabel('README')).toBe('file');
    expect(fileTypeLabel('data.csv', 'text/csv')).toBe('CSV');
  });

  it('formats sizes', () => {
    expect(formatFileSize(2_400_000)).toBe('2.4 MB');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1_500)).toBe('1.5 KB');
  });
});
