export type FileKind =
  | 'spreadsheet'
  | 'document'
  | 'presentation'
  | 'pdf'
  | 'archive'
  | 'audio'
  | 'video'
  | 'code'
  | 'other';

export const FILE_KIND_COLOR: Record<FileKind, string> = {
  spreadsheet: '#0F6E56',
  document: '#185FA5',
  presentation: '#993C1D',
  pdf: '#A32D2D',
  archive: '#5F5E5A',
  audio: '#534AB7',
  video: '#993556',
  code: '#444441',
  other: '#5F5E5A',
};

const BY_EXTENSION: Record<string, FileKind> = {
  csv: 'spreadsheet',
  xls: 'spreadsheet',
  xlsx: 'spreadsheet',
  numbers: 'spreadsheet',
  doc: 'document',
  docx: 'document',
  pages: 'document',
  rtf: 'document',
  odt: 'document',
  ppt: 'presentation',
  pptx: 'presentation',
  key: 'presentation',
  pdf: 'pdf',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  gz: 'archive',
  txt: 'code',
  md: 'code',
  json: 'code',
  js: 'code',
  ts: 'code',
  py: 'code',
  html: 'code',
  css: 'code',
  yml: 'code',
  sql: 'code',
  sh: 'code',
};

const BY_MIME: [RegExp, FileKind][] = [
  [/^audio\//, 'audio'],
  [/^video\//, 'video'],
  [/^application\/pdf$/, 'pdf'],
  [/spreadsheet|excel|^text\/csv$/, 'spreadsheet'],
  [/presentation|powerpoint/, 'presentation'],
  [/wordprocessing|msword|rtf|opendocument\.text/, 'document'],
  [/zip|x-rar|x-7z|x-tar|gzip/, 'archive'],
  [/^text\/|json|javascript|typescript|x-sh|x-python|yaml|sql/, 'code'],
];

export const fileExtension = (name: string) => {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
};

export const fileKind = (name: string, mime = ''): FileKind => {
  const fromExtension = BY_EXTENSION[fileExtension(name)];
  if (fromExtension) return fromExtension;
  const type = mime.toLowerCase();
  return BY_MIME.find(([pattern]) => pattern.test(type))?.[1] ?? 'other';
};

export const fileTypeLabel = (name: string, mime = '') => {
  const extension = fileExtension(name);
  if (extension) return extension.toUpperCase();
  const subtype = mime.split(';')[0]?.split('/')[1]?.trim();
  return subtype ? subtype.toUpperCase() : 'file';
};

export const formatFileSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
};
