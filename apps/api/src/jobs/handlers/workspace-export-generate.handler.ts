import { prisma } from '../../lib/prisma.js';
import { getStorageProvider } from '../../storage/storage-provider.js';
import { workspaceExportGeneratePayloadSchema } from '../../schemas/job.schemas.js';
import {
  buildExportObjectKey,
  markWorkspaceExportFailed,
  markWorkspaceExportProcessing,
  markWorkspaceExportReady,
} from '../../services/workspace-export.service.js';

export async function handleWorkspaceExportGenerate(payload: unknown): Promise<{ status: string }> {
  const input = workspaceExportGeneratePayloadSchema.parse(payload);
  const exportRow = await prisma.workspaceExport.findUnique({
    where: { id: input.exportId },
    select: { id: true, workspaceId: true, status: true },
  });
  if (!exportRow) return { status: 'missing' };
  if (exportRow.status === 'READY') return { status: 'already_ready' };

  const claimed = await markWorkspaceExportProcessing(input.exportId);
  if (!claimed && exportRow.status !== 'PROCESSING') return { status: 'skipped' };

  try {
    const workspace = await prisma.workspace.findUnique({
      where: { id: input.workspaceId },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        logoUrl: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
        deletionRequestedAt: true,
        deletionScheduledFor: true,
      },
    });
    if (!workspace) {
      await markWorkspaceExportFailed(input.exportId, 'WORKSPACE_NOT_FOUND');
      return { status: 'workspace_missing' };
    }

    const [
      memberships,
      invitations,
      projects,
      tasks,
      comments,
      activities,
      attachments,
      auditLogs,
    ] = await Promise.all([
      prisma.workspaceMembership.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          userId: true,
          role: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { displayName: true, email: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 5000,
      }),
      prisma.workspaceInvitation.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          email: true,
          role: true,
          invitedByUserId: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 5000,
      }),
      prisma.project.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          visibility: true,
          status: true,
          createdByUserId: true,
          createdAt: true,
          updatedAt: true,
          archivedAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 5000,
      }),
      prisma.task.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          projectId: true,
          key: true,
          title: true,
          statusId: true,
          priority: true,
          assigneeId: true,
          createdByUserId: true,
          startDate: true,
          dueDate: true,
          estimate: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 20000,
      }),
      prisma.taskComment.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          taskId: true,
          authorUserId: true,
          body: true,
          createdAt: true,
          updatedAt: true,
          deletedAt: true,
          deletedByUserId: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 20000,
      }),
      prisma.taskActivity.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          projectId: true,
          taskId: true,
          actorUserId: true,
          eventType: true,
          metadata: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 50000,
      }),
      prisma.taskAttachment.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          projectId: true,
          taskId: true,
          uploadedByUserId: true,
          fileName: true,
          contentType: true,
          sizeBytes: true,
          status: true,
          uploadedAt: true,
          confirmedAt: true,
          deletedAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 20000,
      }),
      prisma.workspaceAuditLog.findMany({
        where: { workspaceId: input.workspaceId },
        select: {
          id: true,
          actorUserId: true,
          actorDisplayName: true,
          action: true,
          targetType: true,
          targetId: true,
          requestId: true,
          metadata: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 20000,
      }),
    ]);

    const payload = {
      format: 'taskforge.workspace-export.v1',
      exportedAt: new Date().toISOString(),
      workspace,
      memberships: memberships.map((m) => ({
        id: m.id,
        userId: m.userId,
        role: m.role,
        status: m.status,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        displayName: m.user.displayName,
        email: m.user.email,
      })),
      invitations: invitations.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        invitedByUserId: i.invitedByUserId,
        expiresAt: i.expiresAt,
        acceptedAt: i.acceptedAt,
        revokedAt: i.revokedAt,
        createdAt: i.createdAt,
      })),
      projects,
      tasks,
      comments: comments.map((c) => ({
        ...c,
        body: c.deletedAt ? '' : c.body,
      })),
      taskActivities: activities,
      attachments: attachments.map((a) => ({
        // No object keys / signed URLs.
        id: a.id,
        projectId: a.projectId,
        taskId: a.taskId,
        uploadedByUserId: a.uploadedByUserId,
        fileName: a.fileName,
        contentType: a.contentType,
        sizeBytes: a.sizeBytes,
        status: a.status,
        uploadedAt: a.uploadedAt,
        confirmedAt: a.confirmedAt,
        deletedAt: a.deletedAt,
      })),
      auditLogs,
      notes: [
        'No passwords, session tokens, refresh/reset/invitation tokens, presigned URLs, object keys, or raw file bytes are included.',
      ],
    };

    const json = JSON.stringify(payload);
    const storage = getStorageProvider();
    await storage.ensureReady();
    const objectKey = buildExportObjectKey(input.workspaceId, input.exportId);
    const written = await storage.putObject(objectKey, json);
    await markWorkspaceExportReady({
      exportId: input.exportId,
      objectKey,
      fileName: `workspace-export-${workspace.slug}-${input.exportId}.json`,
      contentType: 'application/json; charset=utf-8',
      sizeBytes: written.sizeBytes,
    });

    return { status: 'ready' };
  } catch (error) {
    await markWorkspaceExportFailed(input.exportId, 'EXPORT_GENERATION_FAILED');
    throw error;
  }
}
