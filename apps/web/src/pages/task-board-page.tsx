import { useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
// no shared PageHeader component; use the same inline header pattern as task-list-page
import { TaskBoardColumnView } from '@/components/tasks/task-board-column';
import { TaskBoardFilters } from '@/components/tasks/task-board-filters';
import { ProjectPresence } from '@/components/projects/project-presence';
import { canWriteTasks, invalidateTaskData } from '@/components/tasks/task-utils';
// (no Alert component in this codebase; use inline banners consistent with project-detail-page)
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import { getProject } from '@/features/projects/project-api';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectMembers } from '@/features/projects/project-membership-api';
import { getProjectBoard, moveTask, updateTask } from '@/features/projects/task-api';
import {
  BOARD_COLUMN_LIMIT,
  buildBoardFilters,
  hasBoardFilters,
  parseBoardParams,
} from '@/features/projects/board-params';
import { useProjectTaskRealtime } from '@/features/projects/use-project-task-realtime';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api-client';
import type { TaskBoardResponse, TaskListItem } from '@/types/task';

const OPTIONS_LIMIT = 50;

function findColumnByTaskId(board: TaskBoardResponse, taskId: string) {
  return board.columns.find((column) => column.items.some((item) => item.id === taskId)) ?? null;
}

function findColumnByDroppableId(board: TaskBoardResponse, droppableId: string) {
  if (droppableId.startsWith('column:')) {
    const statusId = droppableId.slice('column:'.length);
    return board.columns.find((column) => column.status.id === statusId) ?? null;
  }
  return findColumnByTaskId(board, droppableId);
}

function reorderBoard(
  board: TaskBoardResponse,
  input: {
    activeTaskId: string;
    overId: string;
    overStatusId?: string | undefined;
  },
): {
  next: TaskBoardResponse;
  statusId: string;
  beforeTaskId: string | null;
  afterTaskId: string | null;
} | null {
  const sourceColumn = findColumnByTaskId(board, input.activeTaskId);
  const targetStatusId = input.overStatusId;
  const targetColumn =
    (targetStatusId
      ? board.columns.find((column) => column.status.id === targetStatusId)
      : undefined) ?? findColumnByDroppableId(board, input.overId);
  if (!sourceColumn || !targetColumn) return null;

  const activeTask = sourceColumn.items.find((item) => item.id === input.activeTaskId);
  if (!activeTask) return null;

  const sourceItems = [...sourceColumn.items];
  const sourceIndex = sourceItems.findIndex((item) => item.id === input.activeTaskId);
  if (sourceIndex === -1) return null;

  const isSameColumn = sourceColumn.status.id === targetColumn.status.id;
  let targetItems = isSameColumn ? sourceItems : [...targetColumn.items];
  let targetIndex = targetItems.findIndex((item) => item.id === input.overId);

  if (input.overId.startsWith('column:')) {
    targetIndex = targetItems.length;
  } else if (targetIndex === -1) {
    targetIndex = targetItems.length;
  }

  if (isSameColumn) {
    if (sourceIndex === targetIndex) return null;
    targetItems = arrayMove(targetItems, sourceIndex, targetIndex);
  } else {
    sourceItems.splice(sourceIndex, 1);
    const moved: TaskListItem = {
      ...activeTask,
      statusId: targetColumn.status.id,
      status: {
        id: targetColumn.status.id,
        key: targetColumn.status.key,
        name: targetColumn.status.name,
        category: targetColumn.status.category,
        color: targetColumn.status.color,
      },
    };
    targetItems.splice(targetIndex, 0, moved);
  }

  const nextColumns = board.columns.map((column) => {
    if (column.status.id === sourceColumn.status.id && isSameColumn) {
      return {
        ...column,
        items: targetItems,
        total: column.total,
        hasMore: column.total > targetItems.length,
      };
    }
    if (column.status.id === sourceColumn.status.id) {
      return {
        ...column,
        items: sourceItems,
        total: Math.max(0, column.total - 1),
        hasMore: Math.max(0, column.total - 1) > sourceItems.length,
      };
    }
    if (column.status.id === targetColumn.status.id) {
      return {
        ...column,
        items: targetItems,
        total: isSameColumn ? column.total : column.total + 1,
        hasMore: (isSameColumn ? column.total : column.total + 1) > targetItems.length,
      };
    }
    return column;
  });

  const movedIndex = targetItems.findIndex((item) => item.id === input.activeTaskId);
  if (movedIndex === -1) return null;
  const beforeTaskId = movedIndex > 0 ? (targetItems[movedIndex - 1]?.id ?? null) : null;
  const afterTaskId =
    movedIndex < targetItems.length - 1 ? (targetItems[movedIndex + 1]?.id ?? null) : null;

  return {
    next: {
      ...board,
      columns: nextColumns,
      total: nextColumns.reduce((sum, column) => sum + column.total, 0),
    },
    statusId: targetColumn.status.id,
    beforeTaskId,
    afterTaskId,
  };
}

export function TaskBoardPage() {
  const { projectId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();
  const queryClient = useQueryClient();
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const workspaceId = searchParams.get('workspaceId') ?? selectedWorkspaceId ?? '';

  useEffect(() => {
    if (workspaceId && workspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(workspaceId);
    }
  }, [workspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  const filterState = useMemo(() => parseBoardParams(searchParams), [searchParams]);
  const filters = useMemo(() => buildBoardFilters(filterState), [filterState]);
  const filtersActive = hasBoardFilters(filterState);

  const projectQuery = useQuery({
    queryKey: ['project', workspaceId, projectId],
    queryFn: () => getProject(workspaceId, projectId),
    enabled: !!workspaceId && !!projectId,
  });

  const boardQueryKey = ['board', workspaceId, projectId, filters] as const;
  const boardQuery = useQuery({
    queryKey: boardQueryKey,
    queryFn: () => getProjectBoard(workspaceId, projectId, filters, BOARD_COLUMN_LIMIT),
    enabled: !!workspaceId && !!projectId,
  });

  const labelsQuery = useQuery({
    queryKey: ['project-labels', workspaceId, projectId, 'board-options'],
    queryFn: () => listProjectLabels(workspaceId, projectId, { page: 1, limit: OPTIONS_LIMIT }),
    enabled: !!workspaceId && !!projectId,
  });

  const membersQuery = useQuery({
    queryKey: ['project-members', workspaceId, projectId, 'board-options'],
    queryFn: () =>
      listProjectMembers(workspaceId, projectId, 1, OPTIONS_LIMIT, { status: 'ACTIVE' }),
    enabled: !!workspaceId && !!projectId,
  });

  const { viewers, viewerCount } = useProjectTaskRealtime({
    workspaceId,
    projectId,
    enabled: !!workspaceId && !!projectId,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const statusMutation = useMutation({
    mutationFn: (input: { taskId: string; statusId: string }) =>
      updateTask(workspaceId, projectId, input.taskId, { statusId: input.statusId }),
    onMutate: (input) => {
      setPendingTaskId(input.taskId);
      setActionError(null);
    },
    onSuccess: async (result) => {
      toast.success(`${result.task.key} moved to ${result.task.status.name}.`);
      await invalidateTaskData(queryClient, workspaceId, projectId);
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : 'Could not update task status.';
      setActionError(message);
      toast.error(message);
    },
    onSettled: () => {
      setPendingTaskId(null);
    },
  });

  const moveMutation = useMutation({
    mutationFn: (input: {
      taskId: string;
      statusId: string;
      beforeTaskId: string | null;
      afterTaskId: string | null;
      expectedUpdatedAt: string;
      nextBoard: TaskBoardResponse;
    }) =>
      moveTask(workspaceId, projectId, input.taskId, {
        statusId: input.statusId,
        beforeTaskId: input.beforeTaskId,
        afterTaskId: input.afterTaskId,
        expectedUpdatedAt: input.expectedUpdatedAt,
      }),
    onMutate: async (input) => {
      setPendingTaskId(input.taskId);
      setActionError(null);
      await queryClient.cancelQueries({ queryKey: ['board', workspaceId, projectId] });
      const previous = queryClient.getQueryData<TaskBoardResponse>(boardQueryKey);
      if (previous) {
        queryClient.setQueryData(boardQueryKey, input.nextBoard);
      }
      return { previous };
    },
    onSuccess: async () => {
      await invalidateTaskData(queryClient, workspaceId, projectId);
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(boardQueryKey, context.previous);
      }
      const code = error instanceof ApiError ? error.code : null;
      const message =
        code === 'TASK_MOVE_CONFLICT'
          ? 'This task changed elsewhere. The board was refreshed.'
          : error instanceof ApiError
            ? error.message
            : 'Could not move task.';
      setActionError(message);
      toast.error(message);
      void queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] });
    },
    onSettled: () => {
      setPendingTaskId(null);
    },
  });

  function updateFilters(next: Partial<typeof filterState>) {
    const merged = { ...filterState, ...next };
    const params = new URLSearchParams(searchParams);
    if (workspaceId) params.set('workspaceId', workspaceId);
    const setOrDelete = (key: string, value: string) => {
      if (value) params.set(key, value);
      else params.delete(key);
    };
    setOrDelete('assigneeId', merged.assigneeId);
    setOrDelete('priority', merged.priority);
    setOrDelete('labelId', merged.labelId);
    setOrDelete('due', merged.due);
    setSearchParams(params);
  }

  function resetFilters() {
    const params = new URLSearchParams();
    if (workspaceId) params.set('workspaceId', workspaceId);
    setSearchParams(params);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const board = queryClient.getQueryData<TaskBoardResponse>(boardQueryKey);
    if (!board) return;

    const activeTaskId = String(active.id);
    const overId = String(over.id);
    const sourceColumn = findColumnByTaskId(board, activeTaskId);
    const targetColumn = findColumnByDroppableId(board, overId);
    if (!sourceColumn || !targetColumn) return;

    const activeTask = sourceColumn.items.find((item) => item.id === activeTaskId);
    if (!activeTask) return;

    const plan = reorderBoard(board, {
      activeTaskId,
      overId,
      overStatusId: targetColumn.status.id,
    });
    if (!plan) return;

    moveMutation.mutate({
      taskId: activeTaskId,
      statusId: plan.statusId,
      beforeTaskId: plan.beforeTaskId,
      afterTaskId: plan.afterTaskId,
      expectedUpdatedAt: activeTask.updatedAt,
      nextBoard: plan.next,
    });
  }

  if (!workspaceId) {
    return (
      <EmptyState title="Select a workspace" description="Choose a workspace to view this board." />
    );
  }

  if (projectQuery.isLoading) return <LoadingState label="Loading project" />;
  if (projectQuery.isError || !projectQuery.data) {
    return (
      <ErrorState
        title="Could not load project"
        description={
          projectQuery.error instanceof ApiError
            ? projectQuery.error.message
            : 'The project could not be loaded.'
        }
        onRetry={() => void projectQuery.refetch()}
      />
    );
  }

  const { project, access } = projectQuery.data;
  const canWrite = canWriteTasks(access) && project.status !== 'ARCHIVED';
  const board = boardQuery.data;
  const statuses = board?.columns.map((column) => column.status) ?? [];
  const optionsWarning =
    (labelsQuery.isError ? 'Labels' : null) ?? (membersQuery.isError ? 'Project members' : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">
            Project <span className="font-mono">{project.key}</span>
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            {project.name} board
          </h1>
          <p className="mt-1 text-sm text-muted">
            Work is grouped by active workflow status. Counts and cards come from the server.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProjectPresence viewers={viewers} viewerCount={viewerCount} />
          <Link
            to={`/app/projects/${projectId}?workspaceId=${encodeURIComponent(workspaceId)}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Back to project
          </Link>
          <Link
            to={`/app/projects/${projectId}/tasks?workspaceId=${encodeURIComponent(workspaceId)}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Task list
          </Link>
        </div>
      </div>

      {project.status === 'ARCHIVED' ? (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
          <p className="font-medium">Project is archived</p>
          <p className="mt-1 text-warning/90">
            This board is read-only. Restore the project before changing task status.
          </p>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger"
        >
          <p className="font-medium">Board update failed</p>
          <p className="mt-1 text-danger/90">{actionError}</p>
        </div>
      ) : null}

      {optionsWarning ? (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
          <p className="font-medium">Some filter options could not load</p>
          <p className="mt-1 text-warning/90">
            {optionsWarning} could not be loaded. You can still use the board and existing filters.
          </p>
        </div>
      ) : null}

      <TaskBoardFilters
        value={filterState}
        members={membersQuery.data?.items ?? []}
        labels={labelsQuery.data?.items ?? []}
        onChange={updateFilters}
        onReset={resetFilters}
        hasFilters={filtersActive}
      />

      {boardQuery.isLoading ? <LoadingState label="Loading board" /> : null}

      {boardQuery.isError ? (
        <ErrorState
          title="Could not load board"
          description={
            boardQuery.error instanceof ApiError
              ? boardQuery.error.message
              : 'The board could not be loaded.'
          }
          onRetry={() => void boardQuery.refetch()}
        />
      ) : null}

      {board ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <CardTitle className="text-base">Project board</CardTitle>
                <CardDescription>
                  {board.total === 1 ? '1 matching task' : `${board.total} matching tasks`} across{' '}
                  {board.columns.length} active {board.columns.length === 1 ? 'column' : 'columns'}.
                </CardDescription>
              </div>
              {filtersActive ? <p className="text-sm text-muted">Filters are active.</p> : null}
            </CardHeader>
          </Card>

          {filtersActive && board.total === 0 ? (
            <EmptyState
              title="No tasks match these filters"
              description="Try clearing a filter or broadening the board view."
              action={
                <Button type="button" variant="secondary" onClick={resetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : null}

          {board.columns.length === 0 ? (
            <EmptyState
              title="No active workflow columns"
              description="This project has no active workflow statuses to show on the board. Use project workflow settings if you can manage them, or open the task list."
              action={
                <Link
                  to={`/app/projects/${projectId}/tasks?workspaceId=${encodeURIComponent(workspaceId)}`}
                  className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                >
                  Open task list
                </Link>
              }
            />
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCorners}
              onDragEnd={handleDragEnd}
            >
              <div
                className="overflow-x-auto pb-2"
                aria-label="Kanban board columns"
                role="region"
                tabIndex={0}
              >
                <div className="flex min-w-max items-stretch gap-4">
                  {board.columns.map((column) => (
                    <TaskBoardColumnView
                      key={column.status.id}
                      column={column}
                      workspaceId={workspaceId}
                      projectId={projectId}
                      statuses={statuses}
                      canWrite={canWrite}
                      filters={filterState}
                      hasFilters={filtersActive}
                      pendingTaskId={pendingTaskId}
                      onStatusChange={(taskId, statusId) =>
                        statusMutation.mutate({ taskId, statusId })
                      }
                    />
                  ))}
                </div>
              </div>
            </DndContext>
          )}
        </div>
      ) : null}
    </div>
  );
}
