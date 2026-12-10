import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { archiveTask, restoreTask } from '@/features/projects/task-api';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import { TaskForm } from '@/components/tasks/task-form';
import { TaskMetaSummary } from '@/components/tasks/task-meta-summary';
import { TaskStatusControl } from '@/components/tasks/task-status-control';
import { TaskSubtasksSection } from '@/components/tasks/task-subtasks-section';
import { TaskCommentsSection } from '@/components/tasks/task-comments-section';
import { TaskChecklist } from '@/components/tasks/task-checklist';
import { TaskAttachmentsSection } from '@/components/tasks/task-attachments-section';
import { TaskActivitySection } from '@/components/tasks/task-activity-section';
import { TaskWatchersSection } from '@/components/tasks/task-watchers-section';
import { TaskDependenciesSection } from '@/components/tasks/task-dependencies-section';
import { canWriteTasks, invalidateTaskData } from '@/components/tasks/task-utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import type { ProjectAccess } from '@/types/project';
import type { Task } from '@/types/task';

export function TaskDetailSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading task…</span>
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-2/3 max-w-xl" />
        <Skeleton className="h-6 w-40" />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Description</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-56" />
        </CardContent>
      </Card>
    </div>
  );
}

interface TaskDetailProps {
  task: Task;
  workspaceId: string;
  projectId: string;
  access: ProjectAccess;
  isProjectArchived: boolean;
}

export function TaskDetail({
  task,
  workspaceId,
  projectId,
  access,
  isProjectArchived,
}: TaskDetailProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const canWrite = canWriteTasks(access);
  const projectEditable = canWrite && !isProjectArchived;
  const taskEditable = projectEditable && task.archivedAt === null;

  const lifecycleMutation = useMutation({
    mutationFn: (action: 'archive' | 'restore') =>
      action === 'archive'
        ? archiveTask(workspaceId, projectId, task.id)
        : restoreTask(workspaceId, projectId, task.id),
    onSuccess: async (_result, action) => {
      setArchiveOpen(false);
      await invalidateTaskData(queryClient, workspaceId, projectId);
      toast.success(action === 'archive' ? 'Task archived.' : 'Task restored.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to update task lifecycle.'));
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">
            Task <span className="font-mono">{task.key}</span>
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight break-words text-ink">
            {task.title}
          </h1>
          {task.parent ? (
            <p className="mt-2 text-sm text-muted">
              Subtask of{' '}
              <Link
                to={`/app/projects/${projectId}/tasks/${task.parent.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                className="font-medium text-brand hover:underline"
              >
                <span className="font-mono text-xs">{task.parent.key}</span> {task.parent.title}
              </Link>
              {task.parent.archivedAt ? (
                <span className="ml-2 text-warning">(archived)</span>
              ) : null}
            </p>
          ) : null}
          {task.milestone ? (
            <p className="mt-2 text-sm text-muted">
              Milestone: <span className="font-medium text-ink">{task.milestone.name}</span>{' '}
              <span className="text-xs">
                ({task.milestone.status.toLowerCase()}
                {task.milestone.targetDate ? `, target ${task.milestone.targetDate}` : ''})
              </span>
            </p>
          ) : null}
          {task.recurrence ? (
            <p className="mt-2 text-sm text-muted">
              Recurring: <span className="font-medium text-ink">{task.recurrence.title}</span>{' '}
              <span className="text-xs">
                ({task.recurrence.frequency.toLowerCase()} x{task.recurrence.interval},{' '}
                {task.recurrence.status.toLowerCase()})
              </span>
              {task.recurrenceOccurrenceDate ? (
                <span className="text-xs"> · occurrence {task.recurrenceOccurrenceDate}</span>
              ) : null}
            </p>
          ) : null}
          <div className="mt-2">
            {task.dependencySummary.blockedByIncompleteCount > 0 ? (
              <Badge variant="warning">
                Blocked by {task.dependencySummary.blockedByIncompleteCount} incomplete task
                {task.dependencySummary.blockedByIncompleteCount === 1 ? '' : 's'}
              </Badge>
            ) : (
              <Badge variant="neutral">No blocking dependencies</Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <TaskStatusControl
            workspaceId={workspaceId}
            projectId={projectId}
            task={task}
            canEdit={projectEditable}
          />
          {taskEditable ? (
            <TaskForm
              workspaceId={workspaceId}
              projectId={projectId}
              task={task}
              triggerLabel="Edit task"
              submitLabel="Save task"
            />
          ) : null}
          {taskEditable ? (
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={lifecycleMutation.isPending}
              onClick={() => setArchiveOpen(true)}
            >
              Archive task
            </Button>
          ) : null}
        </div>
      </div>

      {task.archivedAt !== null ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning"
        >
          <p>This task is archived and read-only.</p>
          {projectEditable ? (
            <Button
              type="button"
              size="sm"
              isLoading={lifecycleMutation.isPending}
              onClick={() => lifecycleMutation.mutate('restore')}
            >
              Restore task
            </Button>
          ) : null}
        </div>
      ) : null}

      {!projectEditable ? (
        <p role="note" className="text-sm text-muted">
          You have read-only access to this task.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Description</CardTitle>
        </CardHeader>
        <CardContent>
          {task.description ? (
            <p className="text-sm leading-6 whitespace-pre-wrap text-ink">{task.description}</p>
          ) : (
            <p className="text-sm text-muted">No description provided.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <TaskMetaSummary task={task} />
          <dl className="grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-muted">Reporter</dt>
              <dd className="text-sm text-ink">{task.createdBy.displayName}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Created</dt>
              <dd className="text-sm text-ink">{task.createdAt}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Updated</dt>
              <dd className="text-sm text-ink">{task.updatedAt}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Comments</dt>
              <dd className="text-sm text-ink">{task.commentCount}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <TaskWatchersSection
        workspaceId={workspaceId}
        projectId={projectId}
        taskId={task.id}
        isWatching={task.isWatching}
        watcherCount={task.watcherCount}
      />

      <TaskSubtasksSection
        workspaceId={workspaceId}
        projectId={projectId}
        parentTaskId={task.id}
        canCreate={projectEditable && task.parentTaskId === null}
        isArchivedParent={task.archivedAt !== null}
      />

      <TaskChecklist
        workspaceId={workspaceId}
        projectId={projectId}
        taskId={task.id}
        canEdit={taskEditable}
      />

      <TaskDependenciesSection
        workspaceId={workspaceId}
        projectId={projectId}
        taskId={task.id}
        canWrite={taskEditable}
        onOpenTask={(id) => {
          void navigate(
            `/app/projects/${projectId}/tasks/${id}?workspaceId=${encodeURIComponent(workspaceId)}`,
          );
        }}
      />

      <TaskAttachmentsSection
        workspaceId={workspaceId}
        projectId={projectId}
        taskId={task.id}
        canWrite={projectEditable}
        taskArchived={task.archivedAt !== null}
        projectArchived={isProjectArchived}
      />

      <TaskCommentsSection
        workspaceId={workspaceId}
        projectId={projectId}
        taskId={task.id}
        canWrite={taskEditable}
        commentCount={task.commentCount}
      />

      <TaskActivitySection workspaceId={workspaceId} projectId={projectId} taskId={task.id} />

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive task?</DialogTitle>
            <DialogDescription>
              {task.key} will become read-only. You can restore it later without changing its
              status.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setArchiveOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={lifecycleMutation.isPending}
              onClick={() => lifecycleMutation.mutate('archive')}
            >
              Confirm archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
