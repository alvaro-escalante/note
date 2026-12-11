import {
  File as FileIcon,
  FileArchive,
  FileCode,
  Image as ImageIcon,
  Music,
  Play,
} from 'lucide-react';
import { FILE_KIND_COLOR, fileKind, type FileKind } from './file-type.js';

/** The white mark on a file tile: letters for Office and PDF, else an icon. */
export const FileGlyph = ({
  kind,
  size = 24,
}: {
  kind: FileKind | 'image';
  size?: number;
}) => {
  switch (kind) {
    case 'spreadsheet':
      return <b className="file-card-letter">X</b>;
    case 'document':
      return <b className="file-card-letter">W</b>;
    case 'presentation':
      return <b className="file-card-letter">P</b>;
    case 'pdf':
      return <b className="file-card-letter file-card-letter-pdf">PDF</b>;
    case 'image':
      return <ImageIcon size={size} color="#fff" aria-hidden="true" />;
    case 'archive':
      return <FileArchive size={size} color="#fff" aria-hidden="true" />;
    case 'audio':
      return <Music size={size} color="#fff" aria-hidden="true" />;
    case 'video':
      return <Play size={size} color="#fff" aria-hidden="true" />;
    case 'code':
      return <FileCode size={size} color="#fff" aria-hidden="true" />;
    default:
      return <FileIcon size={size} color="#fff" aria-hidden="true" />;
  }
};

const IMAGE = /\.(?:png|jpe?g|gif|webp|heic|avif|bmp|svg)$/i;
const IMAGE_COLOR = '#2E6DA4';

/** Kind and tile colour for a file, with images as their own kind. */
export const fileTile = (name: string, mime = '') => {
  if (mime.startsWith('image/') || IMAGE.test(name))
    return { kind: 'image' as const, color: IMAGE_COLOR };
  const kind = fileKind(name, mime);
  return { kind, color: FILE_KIND_COLOR[kind] };
};
