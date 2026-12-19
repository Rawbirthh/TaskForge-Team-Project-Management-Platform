import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma, type WorkflowStatusCategory } from '../generated/prisma/client.js';
import { getActiveMembership } from './membership.service.js';
import { canManageWorkflowStatuses, canReadProjectAccess } from '../policies/workspace.policy.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import type {
  CreateWorkflowStatusInput,
  DeleteWorkflowStatusInput,
  ReorderWorkflowStatusesInput,
  UpdateWorkflowStatusInput,
} from '../schemas/workflow-status.schemas.js';

const DEFAULT_STATUSES: Array<{
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string;
  position: number;
}> = [
  { key: 'BACKLOG', name: 'Backlog', category: 'TODO', color: '#94a3b8', position: 0 },
  { key: 'TODO', name: 'To Do', category: 'TODO', color: '#64748b', position: 1 },
  {
    key: 'IN_PROGRESS',
    name: 'In Progress',
    category: 'IN_PROGRESS',
    color: '#3b82f6',
    position: 2,
  },
  { key: 'REVIEW', name: 'Review', category: 'IN_PROGRESS', color: '#8b5cf6', position: 3 },
  { key: 'DONE', name: 'Done', category: 'DONE', color: '#22c55e', position: 4 },
];

const statusSelect = {
  id: true,
  projectId: true,
  key: true,
  name: true,
  category: true,
  color: true,
  position: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface StatusRow {
  id: string;
  projectId: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
  position: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkflowStatusDto {
  id: string;
  projectId: string;
  key: string;
  name: string;
  category: WorkflowStatusCategory;
  color: string | null;
  position: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkflowStatusListResult {
  items: WorkflowStatusDto[];
}

function toDto(row: StatusRow): WorkflowStatusDto {
  return {
    id: row.id,
    projectId: row.projectId,
    key: row.key,
    name: row.name,
    category: row.category,
    color: row.color,
    position: row.position,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function resolveProjectAccess(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
): Promise<{
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' | null;
  isCreatorWithoutRow: boolean;
  projectStatus: string;
  visibility: 'WORKSPACE' | 'PRIVATE';
  hasActiveMembership: boolean;
}> {
  const workspaceMembership = await getActiveMembership(workspaceId, actorUserId);

  const project = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { id: true, visibility: true, status: true, createdByUserId: true },
  });
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const membershipRow = await prisma.projectMembership.findUnique({
    where: { projectId_userId: { projectId, userId: actorUserId } },
  });
  const isCreatorWithoutRow = !membershipRow && project.createdByUserId === actorUserId;
  const hasActiveMembership =
    (!!membershipRow && membershipRow.status === 'ACTIVE') || isCreatorWithoutRow;
  const projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' | null =
    membershipRow?.status === 'ACTIVE'
      ? membershipRow.role
      : isCreatorWithoutRow
        ? 'MANAGER'
        : null;

  if (
    !canReadProjectAccess(
      workspaceMembership.role,
      project.visibility,
      hasActiveMembership,
      isCreatorWithoutRow,
    )
  ) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  return {
    workspaceRole: workspaceMembership.role,
    projectRole,
    isCreatorWithoutRow,
    projectStatus: project.status,
    visibility: project.visibility,
    hasActiveMembership,
  };
}

function assertManageAccess(
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST',
  projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' | null,
  isCreatorWithoutRow: boolean,
): void {
  const ok = canManageWorkflowStatuses(workspaceRole, projectRole, isCreatorWithoutRow);
  if (!ok) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
}

async function seedDefaults(projectId: string, tx: Prisma.TransactionClient): Promise<void> {
  await tx.projectWorkflowStatus.createMany({
    data: DEFAULT_STATUSES.map((s) => ({
      projectId,
      key: s.key,
      name: s.name,
      category: s.category,
      color: s.color,
      position: s.position,
      isActive: true,
    })),
  });
}

/**
 * Idempotent default-workflow seed for a project. Safe to call concurrently;
 * a unique-constraint race is treated as a successful backfill. Callers must
 * skip archived projects (Feature 13 list behavior; Feature 17 board read).
 */
export async function ensureWorkflowStatusDefaults(projectId: string): Promise<void> {
  await ensureDefaults(projectId);
}

async function ensureDefaults(projectId: string): Promise<void> {
  const count = await prisma.projectWorkflowStatus.count({ where: { projectId } });
  if (count > 0) return;
  try {
    await prisma.$transaction(async (tx) => {
      const recount = await tx.projectWorkflowStatus.count({ where: { projectId } });
      if (recount > 0) return;
      await seedDefaults(projectId, tx);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const meta = error.meta as
        { driverAdapterError?: { cause?: { constraint?: { index?: unknown } } } } | undefined;
      const index = meta?.driverAdapterError?.cause?.constraint?.index;
      const indexStr = typeof index === 'string' ? index : '';
      if (indexStr.includes('_key_key') || indexStr.includes('_name_key')) {
        // Concurrent backfill; re-read will return the winning rows.
        return;
      }
    }
    throw error;
  }
}

function translateKnownError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
    throw new AppError(404, 'WORKFLOW_STATUS_NOT_FOUND', 'Workflow status not found');
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    const meta = error.meta as
      | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: unknown } } } }
      | undefined;
    const index = meta?.driverAdapterError?.cause?.constraint?.index;
    const indexStr = typeof index === 'string' ? index : '';
    const target = meta?.target;
    const fields = Array.isArray(target)
      ? target.map(String)
      : typeof target === 'string'
        ? [target]
        : [];
    if (
      indexStr.includes('_name_key') ||
      fields.some((f) => f === 'name') ||
      error.message.includes('_name_key')
    ) {
      throw new AppError(
        409,
        'WORKFLOW_STATUS_NAME_TAKEN',
        'A workflow status with this name already exists in this project',
      );
    }
    throw new AppError(
      409,
      'WORKFLOW_STATUS_KEY_TAKEN',
      'A workflow status with this key already exists in this project',
    );
  }
  throw error;
}

export async function listWorkflowStatuses(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
): Promise<WorkflowStatusListResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  if (access.projectStatus !== 'ARCHIVED') {
    await ensureDefaults(projectId);
  }

  const rows = await prisma.projectWorkflowStatus.findMany({
    where: { projectId },
    select: statusSelect,
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    take: 50,
  });

  return { items: rows.map((r) => toDto(r)) };
}

export async function createWorkflowStatus(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: CreateWorkflowStatusInput,
): Promise<{ status: WorkflowStatusDto }> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  if (access.projectStatus === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }
  assertManageAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow);

  let created: StatusRow;
  try {
    created = await prisma.$transaction(async (tx) => {
      const count = await tx.projectWorkflowStatus.count({ where: { projectId } });
      if (count >= 50) {
        throw new AppError(
          409,
          'WORKFLOW_STATUS_LIMIT_REACHED',
          'A project may have at most 50 workflow statuses',
        );
      }
      const maxPos = await tx.projectWorkflowStatus.aggregate({
        where: { projectId },
        _max: { position: true },
      });
      const nextPosition = (maxPos._max.position ?? -1) + 1;
      const row = await tx.projectWorkflowStatus.create({
        data: {
          projectId,
          key: input.key,
          name: input.name,
          category: input.category,
          color: input.color === undefined ? null : input.color,
          position: nextPosition,
          isActive: true,
        },
        select: statusSelect,
      });
      return row;
    });
  } catch (error) {
    translateKnownError(error);
  }

  return { status: toDto(created) };
}

export async function updateWorkflowStatus(
  workspaceId: string,
  projectId: string,
  statusId: string,
  actorUserId: string,
  input: UpdateWorkflowStatusInput,
): Promise<{ status: WorkflowStatusDto }> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  if (access.projectStatus === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }
  assertManageAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow);

  const existing = await prisma.projectWorkflowStatus.findFirst({
    where: { id: statusId, projectId },
    select: statusSelect,
  });
  if (!existing) {
    throw new AppError(404, 'WORKFLOW_STATUS_NOT_FOUND', 'Workflow status not found');
  }

  const current = existing;
  const newIsActive = input.isActive ?? current.isActive;

  // Minimum protection: if this status is currently active and contributes to a
  // protected category, and the change would remove that contribution, ensure
  // at least one other active status remains in that category.
  const removingContribution =
    current.isActive &&
    (!newIsActive || (input.category !== undefined && input.category !== current.category));

  let updated: StatusRow;
  try {
    updated = await prisma.$transaction(async (tx) => {
      if (removingContribution && (current.category === 'TODO' || current.category === 'DONE')) {
        const others = await tx.projectWorkflowStatus.count({
          where: {
            projectId,
            id: { not: statusId },
            category: current.category,
            isActive: true,
          },
        });
        if (others < 1) {
          throw new AppError(
            409,
            'WORKFLOW_STATUS_MINIMUM_REQUIRED',
            'A project must retain at least one active TODO and one active DONE status',
          );
        }
      }
      const row = await tx.projectWorkflowStatus.update({
        where: { id: statusId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        select: statusSelect,
      });
      return row;
    });
  } catch (error) {
    translateKnownError(error);
  }

  return { status: toDto(updated) };
}

export async function reorderWorkflowStatuses(
  workspaceId: string,
  projectId: string,
  actorUserId: string,
  input: ReorderWorkflowStatusesInput,
): Promise<WorkflowStatusListResult> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  if (access.projectStatus === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }
  assertManageAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow);

  const all = await prisma.projectWorkflowStatus.findMany({
    where: { projectId },
    select: { id: true },
    take: 50,
  });
  const allIds = new Set(all.map((r) => r.id));

  const provided = input.statusIds;
  if (provided.length !== all.length) {
    throw new AppError(
      400,
      'INVALID_REORDER_LIST',
      'Reorder list must include every workflow status exactly once',
    );
  }
  const seen = new Set<string>();
  for (const id of provided) {
    if (!allIds.has(id) || seen.has(id)) {
      throw new AppError(
        400,
        'INVALID_REORDER_LIST',
        'Reorder list must include every workflow status exactly once',
      );
    }
    seen.add(id);
  }

  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < provided.length; i++) {
      const id = provided[i];
      if (id === undefined) continue;
      await tx.projectWorkflowStatus.update({
        where: { id },
        data: { position: i },
      });
    }
  });

  const rows = await prisma.projectWorkflowStatus.findMany({
    where: { projectId },
    select: statusSelect,
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    take: 50,
  });

  return { items: rows.map((r) => toDto(r)) };
}

export async function deleteWorkflowStatus(
  workspaceId: string,
  projectId: string,
  statusId: string,
  actorUserId: string,
  input: DeleteWorkflowStatusInput,
): Promise<void> {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  if (access.projectStatus === 'ARCHIVED') {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be edited');
  }
  assertManageAccess(access.workspaceRole, access.projectRole, access.isCreatorWithoutRow);

  const existing = await prisma.projectWorkflowStatus.findFirst({
    where: { id: statusId, projectId },
    select: statusSelect,
  });
  if (!existing) {
    throw new AppError(404, 'WORKFLOW_STATUS_NOT_FOUND', 'Workflow status not found');
  }
  const current = existing;

  // Migration target validation (if provided)
  let migrateTo: StatusRow | null = null;
  if (input.migrateToStatusId) {
    if (input.migrateToStatusId === statusId) {
      throw new AppError(
        400,
        'INVALID_MIGRATION_TARGET',
        'Migration target must differ from the status being deleted',
      );
    }
    const target = await prisma.projectWorkflowStatus.findFirst({
      where: { id: input.migrateToStatusId, projectId },
      select: statusSelect,
    });
    if (!target) {
      throw new AppError(
        404,
        'WORKFLOW_STATUS_NOT_FOUND',
        'Migration target workflow status not found',
      );
    }
    const targetRow = target;
    if (!targetRow.isActive) {
      throw new AppError(
        400,
        'INVALID_MIGRATION_TARGET',
        'Migration target must be an active status',
      );
    }
    migrateTo = targetRow;

    // Minimum protection after deletion: ensure target category still has a usable status
    // (deleting current; target remains, so only matters if current is last of its category)
    // Already checked above for current; target is active so counts unchanged for target category.
  }

  try {
    await prisma.$transaction(async (tx) => {
      // Minimum protection (inside transaction for atomicity)
      if (current.isActive && (current.category === 'TODO' || current.category === 'DONE')) {
        const others = await tx.projectWorkflowStatus.count({
          where: {
            projectId,
            id: { not: statusId },
            category: current.category,
            isActive: true,
          },
        });
        if (others < 1) {
          throw new AppError(
            409,
            'WORKFLOW_STATUS_MINIMUM_REQUIRED',
            'A project must retain at least one active TODO and one active DONE status',
          );
        }
      }
      // Feature 14 activates the task branch. A status with tasks can only be
      // removed when a validated same-project active migration target is given.
      if (migrateTo !== null) {
        await tx.task.updateMany({
          where: { projectId, statusId },
          data: { statusId: migrateTo.id },
        });
      } else {
        const taskCount = await tx.task.count({ where: { projectId, statusId } });
        if (taskCount > 0) {
          throw new AppError(
            409,
            'WORKFLOW_STATUS_IN_USE',
            'Workflow status is in use by tasks; provide a migration target',
          );
        }
      }

      await tx.projectWorkflowStatus.delete({ where: { id: statusId } });
    });
  } catch (error) {
    translateKnownError(error);
  }
}

export { DEFAULT_STATUSES as defaultWorkflowStatuses };
