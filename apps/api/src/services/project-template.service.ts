import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { getActiveMembership } from './membership.service.js';
import { canManageProject, canReadProjectAccess } from '../policies/workspace.policy.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import type {
  CreateProjectFromTemplateInput,
  CreateProjectTemplateInput,
  CreateTemplateFromProjectInput,
  UpdateProjectTemplateInput,
  WorkspaceTemplateListQueryInput,
} from '../schemas/project-template.schemas.js';

const templateListSelect = {
  id: true,
  workspaceId: true,
  name: true,
  description: true,
  sourceProjectId: true,
  createdByUserId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { taskDefinitions: true, labels: true } },
} satisfies Prisma.ProjectTemplateSelect;

const templateDetailSelect = {
  id: true,
  workspaceId: true,
  name: true,
  description: true,
  sourceProjectId: true,
  createdByUserId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  workflowStatuses: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      key: true,
      name: true,
      category: true,
      color: true,
      position: true,
      isActive: true,
    },
  },
  labels: {
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, color: true },
  },
  taskDefinitions: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      title: true,
      description: true,
      priority: true,
      estimate: true,
      workflowStatusKey: true,
      position: true,
      labelRefs: { select: { label: { select: { name: true } } } },
      checklistItems: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { id: true, text: true, position: true },
      },
    },
  },
} satisfies Prisma.ProjectTemplateSelect;

type TemplateDetailRow = Prisma.ProjectTemplateGetPayload<{ select: typeof templateDetailSelect }>;
type TemplateListRow = Prisma.ProjectTemplateGetPayload<{ select: typeof templateListSelect }>;

export interface ProjectTemplateListItemDto {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  sourceProjectId: string | null;
  createdByUserId: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  taskDefinitionCount: number;
  labelCount: number;
}

export interface ProjectTemplateDetailDto {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  sourceProjectId: string | null;
  createdByUserId: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  workflowStatuses: Array<{
    id: string;
    key: string;
    name: string;
    category: 'TODO' | 'IN_PROGRESS' | 'DONE';
    color: string | null;
    position: number;
    isActive: boolean;
  }>;
  labels: Array<{ id: string; name: string; color: string | null }>;
  taskDefinitions: Array<{
    id: string;
    title: string;
    description: string | null;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    estimate: number | null;
    workflowStatusKey: string;
    position: number;
    labelNames: string[];
    checklistItems: Array<{ id: string; text: string; position: number }>;
  }>;
}

interface ProjectDto {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  visibility: 'WORKSPACE' | 'PRIVATE';
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
  startDate: string | null;
  targetDate: string | null;
  taskCounter: number;
  createdByUserId: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ProjectAccessDto {
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' | null;
  canRead: boolean;
  canManageProject: boolean;
  canManageMembers: boolean;
}

export interface ProjectWithAccessDto {
  project: ProjectDto;
  access: ProjectAccessDto;
}

function toDateOnly(value: Date | null): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function parseDateOnly(value: string | null | undefined): Date | null {
  if (value === undefined || value === null) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function toListDto(row: TemplateListRow): ProjectTemplateListItemDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    sourceProjectId: row.sourceProjectId,
    createdByUserId: row.createdByUserId,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    taskDefinitionCount: row._count.taskDefinitions,
    labelCount: row._count.labels,
  };
}

function toDetailDto(row: TemplateDetailRow): ProjectTemplateDetailDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    sourceProjectId: row.sourceProjectId,
    createdByUserId: row.createdByUserId,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    workflowStatuses: row.workflowStatuses.map((s) => ({
      id: s.id,
      key: s.key,
      name: s.name,
      category: s.category,
      color: s.color,
      position: s.position,
      isActive: s.isActive,
    })),
    labels: row.labels.map((l) => ({ id: l.id, name: l.name, color: l.color })),
    taskDefinitions: row.taskDefinitions.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      priority: t.priority,
      estimate: t.estimate,
      workflowStatusKey: t.workflowStatusKey,
      position: t.position,
      labelNames: t.labelRefs.map((ref) => ref.label.name),
      checklistItems: t.checklistItems.map((c) => ({
        id: c.id,
        text: c.text,
        position: c.position,
      })),
    })),
  };
}

async function assertWorkspaceOwnerAdmin(workspaceId: string, actorUserId: string) {
  const membership = await getActiveMembership(workspaceId, actorUserId);
  if (!canManageProject(membership.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }
  return membership;
}

function normalizeStatusInput(statuses: CreateProjectTemplateInput['workflowStatuses']) {
  return statuses.map((s, index) => ({
    key: s.key.trim().toUpperCase(),
    name: s.name.trim(),
    category: s.category,
    color: s.color ?? null,
    position: s.position ?? index,
    isActive: s.isActive ?? true,
  }));
}

function normalizeLabelInput(labels: CreateProjectTemplateInput['labels'] | undefined) {
  return (labels ?? []).map((l) => ({ name: l.name.trim(), color: l.color ?? null }));
}

function normalizeTaskInput(tasks: CreateProjectTemplateInput['taskDefinitions'] | undefined) {
  return (tasks ?? []).map((t, index) => ({
    title: t.title.trim(),
    description: t.description?.trim() ? t.description.trim() : null,
    priority: t.priority ?? 'MEDIUM',
    estimate: t.estimate ?? null,
    workflowStatusKey: t.statusKey.trim().toUpperCase(),
    position: t.position ?? index,
    labelNames: Array.from(new Set((t.labelNames ?? []).map((n) => n.trim()))),
    checklistItems: (t.checklistItems ?? []).map((c, cIndex) => ({
      text: c.text.trim(),
      position: c.position ?? cIndex,
    })),
  }));
}

async function createTemplateRows(
  tx: Prisma.TransactionClient,
  templateId: string,
  input: {
    workflowStatuses: ReturnType<typeof normalizeStatusInput>;
    labels: ReturnType<typeof normalizeLabelInput>;
    taskDefinitions: ReturnType<typeof normalizeTaskInput>;
  },
) {
  await tx.projectTemplateWorkflowStatus.createMany({
    data: input.workflowStatuses.map((s) => ({ templateId, ...s })),
  });

  if (input.labels.length > 0) {
    await tx.projectTemplateLabel.createMany({
      data: input.labels.map((l) => ({ templateId, name: l.name, color: l.color })),
    });
  }

  const labels = await tx.projectTemplateLabel.findMany({
    where: { templateId },
    select: { id: true, name: true },
  });
  const labelIdByName = new Map(labels.map((l) => [normalizeName(l.name), l.id]));

  for (const task of input.taskDefinitions) {
    const createdTask = await tx.projectTemplateTaskDefinition.create({
      data: {
        templateId,
        title: task.title,
        description: task.description,
        priority: task.priority,
        estimate: task.estimate,
        workflowStatusKey: task.workflowStatusKey,
        position: task.position,
      },
      select: { id: true },
    });

    const labelIds = Array.from(
      new Set(
        task.labelNames
          .map((name) => labelIdByName.get(normalizeName(name)))
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (labelIds.length > 0) {
      await tx.projectTemplateTaskDefinitionLabel.createMany({
        data: labelIds.map((labelId) => ({ taskDefinitionId: createdTask.id, labelId })),
      });
    }

    if (task.checklistItems.length > 0) {
      await tx.projectTemplateTaskChecklistItem.createMany({
        data: task.checklistItems.map((item) => ({
          taskDefinitionId: createdTask.id,
          text: item.text,
          position: item.position,
        })),
      });
    }
  }
}

export async function listProjectTemplates(
  workspaceId: string,
  actorUserId: string,
  query: WorkspaceTemplateListQueryInput,
): Promise<{ items: ProjectTemplateListItemDto[]; page: number; limit: number; total: number }> {
  await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);

  const where: Prisma.ProjectTemplateWhereInput = { workspaceId };
  if (query.archived === 'active') where.archivedAt = null;
  if (query.archived === 'archived') where.archivedAt = { not: null };
  if (query.q) where.name = { contains: query.q };

  const [rows, total] = await Promise.all([
    prisma.projectTemplate.findMany({
      where,
      select: templateListSelect,
      orderBy: [{ [query.sort]: query.direction }, { id: query.direction }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.projectTemplate.count({ where }),
  ]);

  return { items: rows.map(toListDto), page: query.page, limit: query.limit, total };
}

export async function getProjectTemplate(
  workspaceId: string,
  templateId: string,
  actorUserId: string,
): Promise<ProjectTemplateDetailDto> {
  await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  const row = await prisma.projectTemplate.findFirst({
    where: { id: templateId, workspaceId },
    select: templateDetailSelect,
  });
  if (!row) throw new AppError(404, 'TEMPLATE_NOT_FOUND', 'Project template not found');
  return toDetailDto(row);
}

export async function createProjectTemplate(
  workspaceId: string,
  actorUserId: string,
  input: CreateProjectTemplateInput,
): Promise<ProjectTemplateDetailDto> {
  await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const template = await tx.projectTemplate.create({
        data: {
          workspaceId,
          name: input.name.trim(),
          description: input.description?.trim() ? input.description.trim() : null,
          createdByUserId: actorUserId,
        },
        select: { id: true },
      });

      await createTemplateRows(tx, template.id, {
        workflowStatuses: normalizeStatusInput(input.workflowStatuses),
        labels: normalizeLabelInput(input.labels),
        taskDefinitions: normalizeTaskInput(input.taskDefinitions),
      });

      return tx.projectTemplate.findUniqueOrThrow({
        where: { id: template.id },
        select: templateDetailSelect,
      });
    });

    return toDetailDto(created);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'TEMPLATE_NAME_CONFLICT', 'A template with this name already exists');
    }
    throw error;
  }
}

export async function createTemplateFromProject(
  workspaceId: string,
  actorUserId: string,
  input: CreateTemplateFromProjectInput,
): Promise<ProjectTemplateDetailDto> {
  const membership = await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);

  const sourceProject = await prisma.project.findFirst({
    where: { id: input.sourceProjectId, workspaceId },
    select: {
      id: true,
      workspaceId: true,
      name: true,
      description: true,
      visibility: true,
      createdByUserId: true,
      workflowStatuses: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          key: true,
          name: true,
          category: true,
          color: true,
          position: true,
          isActive: true,
        },
      },
      labels: {
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, color: true },
      },
      projectMemberships: {
        where: { userId: actorUserId, status: 'ACTIVE' },
        select: { role: true },
        take: 1,
      },
      tasks: {
        where: { archivedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          title: true,
          description: true,
          priority: true,
          estimate: true,
          status: { select: { key: true } },
          labels: { select: { label: { select: { name: true } } } },
          checklistItems: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { text: true, position: true },
          },
        },
      },
    },
  });
  if (!sourceProject) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }

  const hasActiveMembership = sourceProject.projectMemberships.length > 0;
  const isCreatorWithoutRow = sourceProject.createdByUserId === actorUserId && !hasActiveMembership;
  const canRead = canReadProjectAccess(
    membership.role,
    sourceProject.visibility,
    hasActiveMembership,
    isCreatorWithoutRow,
  );
  if (!canRead) {
    throw new AppError(403, 'FORBIDDEN', 'Forbidden');
  }

  if (sourceProject.tasks.length > 200) {
    throw new AppError(
      400,
      'TEMPLATE_SOURCE_LIMIT_EXCEEDED',
      'Source project has too many tasks to snapshot (max 200)',
    );
  }
  for (const task of sourceProject.tasks) {
    if (task.checklistItems.length > 50) {
      throw new AppError(
        400,
        'TEMPLATE_SOURCE_LIMIT_EXCEEDED',
        'A source task has too many checklist items to snapshot (max 50)',
      );
    }
  }

  const workflowStatuses = sourceProject.workflowStatuses.map((s, index) => ({
    key: s.key,
    name: s.name,
    category: s.category,
    color: s.color,
    position: s.position ?? index,
    isActive: s.isActive,
  }));
  if (
    !workflowStatuses.some((s) => s.isActive && s.category === 'TODO') ||
    !workflowStatuses.some((s) => s.isActive && s.category === 'DONE')
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Source project workflow must include active TODO and DONE statuses',
    );
  }

  const labels = sourceProject.labels.map((l) => ({ name: l.name, color: l.color }));
  const taskDefinitions = sourceProject.tasks.map((t, index) => ({
    title: t.title,
    description: t.description,
    priority: t.priority,
    estimate: t.estimate,
    workflowStatusKey: t.status.key,
    position: index,
    labelNames: t.labels.map((ref) => ref.label.name),
    checklistItems: t.checklistItems.map((item, cIndex) => ({
      text: item.text,
      position: item.position ?? cIndex,
    })),
  }));

  try {
    const created = await prisma.$transaction(async (tx) => {
      const template = await tx.projectTemplate.create({
        data: {
          workspaceId,
          name: input.name.trim(),
          description: input.description?.trim()
            ? input.description.trim()
            : sourceProject.description,
          sourceProjectId: sourceProject.id,
          createdByUserId: actorUserId,
        },
        select: { id: true },
      });
      await createTemplateRows(tx, template.id, { workflowStatuses, labels, taskDefinitions });
      return tx.projectTemplate.findUniqueOrThrow({
        where: { id: template.id },
        select: templateDetailSelect,
      });
    });
    return toDetailDto(created);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'TEMPLATE_NAME_CONFLICT', 'A template with this name already exists');
    }
    throw error;
  }
}

export async function updateProjectTemplate(
  workspaceId: string,
  templateId: string,
  actorUserId: string,
  input: UpdateProjectTemplateInput,
): Promise<ProjectTemplateDetailDto> {
  await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const existing = await prisma.projectTemplate.findFirst({
    where: { id: templateId, workspaceId },
    select: { id: true },
  });
  if (!existing) throw new AppError(404, 'TEMPLATE_NOT_FOUND', 'Project template not found');

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.projectTemplate.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() ? input.description.trim() : null }
            : {}),
        },
        select: { id: true },
      });

      const replacesCollections =
        input.workflowStatuses !== undefined ||
        input.labels !== undefined ||
        input.taskDefinitions !== undefined;
      if (replacesCollections) {
        await tx.projectTemplateTaskDefinition.deleteMany({ where: { templateId: existing.id } });
        await tx.projectTemplateLabel.deleteMany({ where: { templateId: existing.id } });
        await tx.projectTemplateWorkflowStatus.deleteMany({ where: { templateId: existing.id } });
        await createTemplateRows(tx, existing.id, {
          workflowStatuses: normalizeStatusInput(input.workflowStatuses ?? []),
          labels: normalizeLabelInput(input.labels),
          taskDefinitions: normalizeTaskInput(input.taskDefinitions),
        });
      }

      return tx.projectTemplate.findUniqueOrThrow({
        where: { id: existing.id },
        select: templateDetailSelect,
      });
    });
    return toDetailDto(updated);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'TEMPLATE_NAME_CONFLICT', 'A template with this name already exists');
    }
    throw error;
  }
}

export async function archiveProjectTemplate(
  workspaceId: string,
  templateId: string,
  actorUserId: string,
): Promise<ProjectTemplateDetailDto> {
  await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const existing = await prisma.projectTemplate.findFirst({
    where: { id: templateId, workspaceId },
    select: { id: true, archivedAt: true },
  });
  if (!existing) throw new AppError(404, 'TEMPLATE_NOT_FOUND', 'Project template not found');
  if (!existing.archivedAt) {
    await prisma.projectTemplate.update({
      where: { id: existing.id },
      data: { archivedAt: new Date() },
      select: { id: true },
    });
  }
  return getProjectTemplate(workspaceId, templateId, actorUserId);
}

export async function restoreProjectTemplate(
  workspaceId: string,
  templateId: string,
  actorUserId: string,
): Promise<ProjectTemplateDetailDto> {
  await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const existing = await prisma.projectTemplate.findFirst({
    where: { id: templateId, workspaceId },
    select: { id: true, archivedAt: true },
  });
  if (!existing) throw new AppError(404, 'TEMPLATE_NOT_FOUND', 'Project template not found');
  if (existing.archivedAt) {
    await prisma.projectTemplate.update({
      where: { id: existing.id },
      data: { archivedAt: null },
      select: { id: true },
    });
  }
  return getProjectTemplate(workspaceId, templateId, actorUserId);
}

function toProjectDto(row: {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  visibility: 'WORKSPACE' | 'PRIVATE';
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
  startDate: Date | null;
  targetDate: Date | null;
  taskCounter: number;
  createdByUserId: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): ProjectDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    key: row.key,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    status: row.status,
    startDate: toDateOnly(row.startDate),
    targetDate: toDateOnly(row.targetDate),
    taskCounter: row.taskCounter,
    createdByUserId: row.createdByUserId,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createProjectFromTemplate(
  workspaceId: string,
  actorUserId: string,
  input: CreateProjectFromTemplateInput,
): Promise<ProjectWithAccessDto> {
  const membership = await assertWorkspaceOwnerAdmin(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);

  const template = await prisma.projectTemplate.findFirst({
    where: { id: input.templateId, workspaceId },
    select: {
      id: true,
      archivedAt: true,
      workflowStatuses: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          key: true,
          name: true,
          category: true,
          color: true,
          position: true,
          isActive: true,
        },
      },
      labels: { select: { id: true, name: true, color: true } },
      taskDefinitions: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          title: true,
          description: true,
          priority: true,
          estimate: true,
          workflowStatusKey: true,
          position: true,
          labelRefs: { select: { label: { select: { name: true } } } },
          checklistItems: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { text: true, position: true },
          },
        },
      },
    },
  });

  if (!template) throw new AppError(404, 'TEMPLATE_NOT_FOUND', 'Project template not found');
  if (template.archivedAt)
    throw new AppError(409, 'TEMPLATE_ARCHIVED', 'Archived template cannot be used');
  if (template.taskDefinitions.length > 200) {
    throw new AppError(
      400,
      'TEMPLATE_SOURCE_LIMIT_EXCEEDED',
      'Template has too many task definitions',
    );
  }

  const statusRows = template.workflowStatuses;
  if (
    !statusRows.some((s) => s.isActive && s.category === 'TODO') ||
    !statusRows.some((s) => s.isActive && s.category === 'DONE')
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Template workflow must include active TODO and DONE statuses',
    );
  }

  try {
    const project = await prisma.$transaction(async (tx) => {
      const createdProject = await tx.project.create({
        data: {
          workspaceId,
          key: input.key,
          name: input.name.trim(),
          description: input.description?.trim() ? input.description.trim() : null,
          visibility: input.visibility,
          status: input.status,
          startDate: parseDateOnly(input.startDate),
          targetDate: parseDateOnly(input.targetDate),
          createdByUserId: actorUserId,
          taskCounter: 0,
        },
        select: {
          id: true,
          workspaceId: true,
          key: true,
          name: true,
          description: true,
          visibility: true,
          status: true,
          startDate: true,
          targetDate: true,
          taskCounter: true,
          createdByUserId: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.projectMembership.create({
        data: {
          projectId: createdProject.id,
          userId: actorUserId,
          role: 'MANAGER',
          status: 'ACTIVE',
        },
      });

      await tx.projectWorkflowStatus.createMany({
        data: statusRows.map((s, index) => ({
          projectId: createdProject.id,
          key: s.key,
          name: s.name,
          category: s.category,
          color: s.color,
          position: s.position ?? index,
          isActive: s.isActive,
        })),
      });

      const createdStatuses = await tx.projectWorkflowStatus.findMany({
        where: { projectId: createdProject.id },
        select: { id: true, key: true, category: true, isActive: true, position: true },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      const statusIdByKey = new Map(createdStatuses.map((s) => [s.key.toUpperCase(), s.id]));
      const defaultStatus =
        createdStatuses.find((s) => s.isActive && s.category === 'TODO') ??
        createdStatuses.find((s) => s.category === 'TODO') ??
        createdStatuses[0];
      if (!defaultStatus) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Template workflow statuses are invalid');
      }

      const labelRows = template.labels;
      if (labelRows.length > 0) {
        await tx.projectLabel.createMany({
          data: labelRows.map((l) => ({
            projectId: createdProject.id,
            name: l.name,
            color: l.color,
          })),
        });
      }
      const createdLabels = await tx.projectLabel.findMany({
        where: { projectId: createdProject.id },
        select: { id: true, name: true },
      });
      const labelIdByName = new Map(createdLabels.map((l) => [normalizeName(l.name), l.id]));

      // Lock project row for task key allocation.
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${createdProject.id} FOR UPDATE`;
      let counter = 0;

      for (const taskDef of template.taskDefinitions) {
        counter += 1;
        const statusId =
          statusIdByKey.get(taskDef.workflowStatusKey.toUpperCase()) ?? defaultStatus.id;
        const task = await tx.task.create({
          data: {
            workspaceId,
            projectId: createdProject.id,
            key: `${createdProject.key}-${counter}`,
            title: taskDef.title,
            description: taskDef.description,
            statusId,
            createdByUserId: actorUserId,
            priority: taskDef.priority,
            estimate: taskDef.estimate,
          },
          select: { id: true },
        });

        const labelIds = Array.from(
          new Set(
            taskDef.labelRefs
              .map((ref) => labelIdByName.get(normalizeName(ref.label.name)))
              .filter((id): id is string => Boolean(id)),
          ),
        );
        if (labelIds.length > 0) {
          await tx.taskLabel.createMany({
            data: labelIds.map((labelId) => ({
              taskId: task.id,
              labelId,
              projectId: createdProject.id,
            })),
          });
        }

        if (taskDef.checklistItems.length > 0) {
          await tx.taskChecklistItem.createMany({
            data: taskDef.checklistItems.map((item, index) => ({
              workspaceId,
              projectId: createdProject.id,
              taskId: task.id,
              text: item.text,
              position: item.position ?? index,
              isCompleted: false,
              createdByUserId: actorUserId,
            })),
          });
        }
      }

      const finalProject = await tx.project.update({
        where: { id: createdProject.id },
        data: { taskCounter: counter },
        select: {
          id: true,
          workspaceId: true,
          key: true,
          name: true,
          description: true,
          visibility: true,
          status: true,
          startDate: true,
          targetDate: true,
          taskCounter: true,
          createdByUserId: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      return finalProject;
    });

    return {
      project: toProjectDto(project),
      access: {
        workspaceRole: membership.role,
        projectRole: 'MANAGER',
        canRead: true,
        canManageProject: true,
        canManageMembers: true,
      },
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const metaTarget = error.meta?.target;
      const target = Array.isArray(metaTarget)
        ? metaTarget.join(',')
        : typeof metaTarget === 'string'
          ? metaTarget
          : '';
      if (target.includes('key')) {
        throw new AppError(
          409,
          'PROJECT_KEY_CONFLICT',
          'A project with this key already exists in workspace',
        );
      }
      if (target.includes('name')) {
        throw new AppError(
          409,
          'PROJECT_NAME_CONFLICT',
          'A project with this name already exists in workspace',
        );
      }
      throw new AppError(409, 'CONFLICT', 'Project conflict');
    }
    throw error;
  }
}
