import type { NotesRepository } from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';
import { isLockedBody } from '../lock/crypto.js';
import { attachmentNode, appendToBody } from './end-of-note.js';
import type { AttachmentService } from './service.js';
import type { AttachmentItem } from './storage.js';

/**
 * Copies an image to another note, after its last line. The original stays;
 * the copy is a new attachment of the other note.
 */
export const copyImageToNote = async ({
  service,
  repo,
  item,
  targetId,
}: {
  service: AttachmentService;
  repo: Pick<NotesRepository, 'note' | 'updateNote'>;
  item: AttachmentItem;
  targetId: string;
}) => {
  const target = await repo.note(targetId);
  if (target.deletedAt) throw new Error(t('That note is in Recently Deleted.'));
  if (isLockedBody(target.body))
    throw new Error(t('Unlock that note to add an image to it.'));
  const blob = await service.downloadFile(item, new AbortController().signal);
  if (!blob) throw new Error(t('That image is not available yet.'));
  const file = new File([blob], item.originalName, { type: item.mime });
  const [added] = await service.enqueue(targetId, [file]);
  if (!added) return;
  // Read again: the note may have changed while the copy was read.
  const latest = await repo.note(targetId);
  await repo.updateNote(targetId, {
    body: appendToBody(latest.body, [attachmentNode(added)]),
    editedAt: new Date().toISOString(),
  });
};
