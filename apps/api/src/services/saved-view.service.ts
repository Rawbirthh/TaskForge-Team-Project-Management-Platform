import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { getActiveMembership } from './membership.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import {
  savedViewListQuerySchema,
  taskListSavedConfigSchemaExport,
  workspaceSearchSavedConfigSchemaExport,
  type CreateSavedViewInput,
  type ReorderSavedViewsInput,
  type SavedViewListQueryInput,
  type SavedViewSurface,
  type UpdateSavedViewInput,
  type TaskListSavedConfig,
  type WorkspaceSearchSavedConfig,
} from '../schemas/saved-view.schemas.js';

const MAX_VIEWS_PER_SURFACE = 50;

const savedViewSelect = {
  id: true,
  workspaceId: true,
  ownerUserId: true,
  surface: true,
  name: true,
  position: true,
  schemaVersion: true,
  config: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SavedViewRow = Prisma.SavedViewGetPayload<{ select: typeof savedViewSelect }>;

export interface SavedViewSummaryDto {
  id: string;
  workspaceId: string;
  surface: SavedViewSurface;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedViewDetailDto extends SavedViewSummaryDto {
  config: TaskListSavedConfig | WorkspaceSearchSavedConfig;
  schemaVersion: number;
}

function toSummary(row: SavedViewRow): SavedViewSummaryDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    surface: row.surface,
    name: row.name,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parseConfig(
  surface: SavedViewSurface,
  config: unknown,
): TaskListSavedConfig | WorkspaceSearchSavedConfig {
  if (surface === 'TASK_LIST') {
    const parsed = taskListSavedConfigSchemaExport.safeParse(config);
    if (!parsed.success)
      throw new AppError(500, 'SAVED_VIEW_CONFIG_INVALID', 'Stored saved view config is invalid');
    return parsed.data;
  }
  const parsed = workspaceSearchSavedConfigSchemaExport.safeParse(config);
  if (!parsed.success)
    throw new AppError(500, 'SAVED_VIEW_CONFIG_INVALID', 'Stored saved view config is invalid');
  return parsed.data;
}

function toDetail(row: SavedViewRow): SavedViewDetailDto {
  return {
    ...toSummary(row),
    schemaVersion: row.schemaVersion,
    config: parseConfig(row.surface, row.config),
  };
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function requireWorkspaceMember(workspaceId: string, actorUserId: string) {
  await getActiveMembership(workspaceId, actorUserId);
}

async function getOwnedViewOrThrow(workspaceId: string, actorUserId: string, viewId: string) {
  await requireWorkspaceMember(workspaceId, actorUserId);
  const row = await prisma.savedView.findFirst({
    where: { id: viewId, workspaceId, ownerUserId: actorUserId },
    select: savedViewSelect,
  });
  if (!row) throw new AppError(404, 'SAVED_VIEW_NOT_FOUND', 'Saved view not found');
  return row;
}

function validateConfigForSurface(
  surface: SavedViewSurface,
  config: unknown,
): TaskListSavedConfig | WorkspaceSearchSavedConfig {
  if (surface === 'TASK_LIST') {
    const parsed = taskListSavedConfigSchemaExport.safeParse(config);
    if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', 'Invalid saved view config');
    return parsed.data;
  }
  const parsed = workspaceSearchSavedConfigSchemaExport.safeParse(config);
  if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', 'Invalid saved view config');
  return parsed.data;
}

export async function listSavedViews(
  workspaceId: string,
  actorUserId: string,
  query: SavedViewListQueryInput,
) {
  const parsed = savedViewListQuerySchema.parse(query);
  await requireWorkspaceMember(workspaceId, actorUserId);
  const where = { workspaceId, ownerUserId: actorUserId, surface: parsed.surface };
  const [rows, total] = await Promise.all([
    prisma.savedView.findMany({
      where,
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      skip: (parsed.page - 1) * parsed.limit,
      take: parsed.limit,
      select: savedViewSelect,
    }),
    prisma.savedView.count({ where }),
  ]);
  return { items: rows.map(toSummary), page: parsed.page, limit: parsed.limit, total };
}

export async function createSavedView(
  workspaceId: string,
  actorUserId: string,
  input: CreateSavedViewInput,
): Promise<SavedViewDetailDto> {
  await requireWorkspaceMember(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const name = input.name.trim();
  const normalizedName = normalizeName(name);
  const config = validateConfigForSurface(input.surface, input.config);

  return prisma.$transaction(async (tx) => {
    const count = await tx.savedView.count({
      where: { workspaceId, ownerUserId: actorUserId, surface: input.surface },
    });
    if (count >= MAX_VIEWS_PER_SURFACE) {
      throw new AppError(
        409,
        'SAVED_VIEW_LIMIT_REACHED',
        `You can save up to ${MAX_VIEWS_PER_SURFACE} views per surface`,
      );
    }
    const last = await tx.savedView.findFirst({
      where: { workspaceId, ownerUserId: actorUserId, surface: input.surface },
      orderBy: [{ position: 'desc' }, { createdAt: 'desc' }],
      select: { position: true },
    });
    const position = (last?.position ?? 0) + 1024;
    try {
      const row = await tx.savedView.create({
        data: {
          workspaceId,
          ownerUserId: actorUserId,
          surface: input.surface,
          name,
          normalizedName,
          config: config,
          position,
          schemaVersion: 1,
        },
        select: savedViewSelect,
      });
      return toDetail(row);
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new AppError(
          409,
          'SAVED_VIEW_NAME_CONFLICT',
          'A saved view with this name already exists',
        );
      }
      throw error;
    }
  });
}

export async function getSavedView(
  workspaceId: string,
  actorUserId: string,
  viewId: string,
): Promise<SavedViewDetailDto> {
  const row = await getOwnedViewOrThrow(workspaceId, actorUserId, viewId);
  return toDetail(row);
}

export async function updateSavedView(
  workspaceId: string,
  actorUserId: string,
  viewId: string,
  input: UpdateSavedViewInput,
): Promise<SavedViewDetailDto> {
  await assertWorkspaceWritable(workspaceId);
  const existing = await getOwnedViewOrThrow(workspaceId, actorUserId, viewId);
  const data: Prisma.SavedViewUpdateInput = {};
  if (input.name !== undefined) {
    data.name = input.name.trim();
    data.normalizedName = normalizeName(input.name);
  }
  if (input.config !== undefined) {
    data.config = validateConfigForSurface(existing.surface, input.config);
  }
  try {
    const row = await prisma.savedView.update({
      where: { id: existing.id },
      data,
      select: savedViewSelect,
    });
    return toDetail(row);
  } catch (error) {
    if (isUniqueConflict(error)) {
      throw new AppError(
        409,
        'SAVED_VIEW_NAME_CONFLICT',
        'A saved view with this name already exists',
      );
    }
    throw error;
  }
}

function makeCopyName(base: string, taken: Set<string>): string {
  const suffixBase = `${base} (copy)`;
  const norm = (v: string) => normalizeName(v);
  if (!taken.has(norm(suffixBase)) && suffixBase.length <= 60) return suffixBase;
  for (let i = 2; i < 100; i++) {
    const suffix = ` (copy ${i})`;
    const trimmedBase = base.slice(0, Math.max(1, 60 - suffix.length));
    const candidate = `${trimmedBase}${suffix}`;
    if (!taken.has(norm(candidate))) return candidate;
  }
  return `${base.slice(0, 52)} copy`;
}

export async function duplicateSavedView(
  workspaceId: string,
  actorUserId: string,
  viewId: string,
): Promise<SavedViewDetailDto> {
  await assertWorkspaceWritable(workspaceId);
  const existing = await getOwnedViewOrThrow(workspaceId, actorUserId, viewId);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.savedView.findMany({
      where: { workspaceId, ownerUserId: actorUserId, surface: existing.surface },
      select: { name: true, normalizedName: true, position: true },
      orderBy: [{ position: 'asc' }],
    });
    if (rows.length >= MAX_VIEWS_PER_SURFACE) {
      throw new AppError(
        409,
        'SAVED_VIEW_LIMIT_REACHED',
        `You can save up to ${MAX_VIEWS_PER_SURFACE} views per surface`,
      );
    }
    const taken = new Set(rows.map((r) => r.normalizedName));
    const name = makeCopyName(existing.name, taken);
    const lastPos = rows.length > 0 ? rows[rows.length - 1]!.position : 0;
    try {
      const row = await tx.savedView.create({
        data: {
          workspaceId,
          ownerUserId: actorUserId,
          surface: existing.surface,
          name,
          normalizedName: normalizeName(name),
          config: existing.config as Prisma.InputJsonValue,
          position: lastPos + 1024,
          schemaVersion: 1,
        },
        select: savedViewSelect,
      });
      return toDetail(row);
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new AppError(
          409,
          'SAVED_VIEW_NAME_CONFLICT',
          'A saved view with this name already exists',
        );
      }
      throw error;
    }
  });
}

export async function reorderSavedViews(
  workspaceId: string,
  actorUserId: string,
  input: ReorderSavedViewsInput,
) {
  await requireWorkspaceMember(workspaceId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  const rows = await prisma.savedView.findMany({
    where: { workspaceId, ownerUserId: actorUserId, surface: input.surface },
    select: { id: true },
  });
  if (rows.length !== input.orderedViewIds.length) {
    throw new AppError(
      400,
      'INVALID_SAVED_VIEW_ORDER',
      'orderedViewIds must contain exactly the current saved view IDs for this surface',
    );
  }
  const existing = new Set(rows.map((r) => r.id));
  for (const id of input.orderedViewIds) {
    if (!existing.has(id)) {
      throw new AppError(
        400,
        'INVALID_SAVED_VIEW_ORDER',
        'orderedViewIds must contain exactly the current saved view IDs for this surface',
      );
    }
  }
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < input.orderedViewIds.length; i++) {
      const id = input.orderedViewIds[i];
      if (!id) continue;
      await tx.savedView.update({ where: { id }, data: { position: (i + 1) * 1024 } });
    }
  });
  const updated = await prisma.savedView.findMany({
    where: { workspaceId, ownerUserId: actorUserId, surface: input.surface },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: savedViewSelect,
  });
  return { items: updated.map(toSummary) };
}

export async function deleteSavedView(workspaceId: string, actorUserId: string, viewId: string) {
  await assertWorkspaceWritable(workspaceId);
  const existing = await getOwnedViewOrThrow(workspaceId, actorUserId, viewId);
  await prisma.savedView.delete({ where: { id: existing.id } });
  return { deleted: true as const, viewId: existing.id };
}
