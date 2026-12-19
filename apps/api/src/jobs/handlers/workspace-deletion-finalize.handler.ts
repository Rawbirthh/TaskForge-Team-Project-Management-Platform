import { prisma } from '../../lib/prisma.js';
import { getStorageProvider } from '../../storage/storage-provider.js';
import { workspaceDeletionFinalizePayloadSchema } from '../../schemas/job.schemas.js';
import { finalizeWorkspaceDeletion } from '../../services/workspace-lifecycle.service.js';

async function deleteObjects(keys: string[]): Promise<void> {
  const storage = getStorageProvider();
  for (const key of keys) {
    if (!key) continue;
    await storage.deleteObject(key);
  }
}

export async function handleWorkspaceDeletionFinalize(
  payload: unknown,
): Promise<{ status: string }> {
  const input = workspaceDeletionFinalizePayloadSchema.parse(payload);

  const workspace = await prisma.workspace.findUnique({
    where: { id: input.workspaceId },
    select: { id: true, deletionRequestedAt: true, deletionScheduledFor: true },
  });
  if (!workspace) return { status: 'missing' };
  if (!workspace.deletionRequestedAt || !workspace.deletionScheduledFor)
    return { status: 'not_pending' };
  if (workspace.deletionScheduledFor.toISOString() !== input.scheduledFor)
    return { status: 'schedule_mismatch' };
  if (workspace.deletionScheduledFor > new Date()) return { status: 'not_due' };

  // Cleanup attachment objects (DB rows will cascade on workspace delete).
  const attachments = await prisma.taskAttachment.findMany({
    where: { workspaceId: input.workspaceId, objectKey: { not: '' } },
    select: { objectKey: true },
    take: 10000,
  });
  await deleteObjects(attachments.map((a) => a.objectKey));

  // Cleanup export artifacts.
  const exports = await prisma.workspaceExport.findMany({
    where: { workspaceId: input.workspaceId, objectKey: { not: null } },
    select: { objectKey: true },
    take: 10000,
  });
  await deleteObjects(exports.map((e) => e.objectKey).filter((v): v is string => Boolean(v)));

  const result = await finalizeWorkspaceDeletion({
    workspaceId: input.workspaceId,
    scheduledForIso: input.scheduledFor,
  });

  return { status: result.deleted ? 'deleted' : (result.reason ?? 'skipped') };
}
