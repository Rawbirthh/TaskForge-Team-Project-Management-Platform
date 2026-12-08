import { attachmentPendingCleanupPayloadSchema } from '../../schemas/job.schemas.js';
import { cleanupStalePendingAttachments } from '../../services/task-attachment.service.js';

export async function handleAttachmentPendingCleanup(
  payload: unknown,
): Promise<{ deleted: number }> {
  const parsed = attachmentPendingCleanupPayloadSchema.parse(payload);
  if (parsed.trigger === 'MANUAL' || parsed.trigger === 'SCHEDULED') {
    return cleanupStalePendingAttachments();
  }
  return cleanupStalePendingAttachments();
}
