import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { updateTask } from '@/features/projects/task-api';
import {
  getProjectErrorMessage,
  getProjectFieldErrors,
} from '@/features/projects/project-form-utils';
import { invalidateTaskData } from '@/components/tasks/task-utils';
import { Badge } from '@/components/ui/badge';
import type { WorkflowStatusCategory } from '@/types/project';
import type { Task, TaskStatus } from '@/types/task';

const categoryVariants: Record<WorkflowStatusCategory, 'neutral' | 'info' | 'success'> = {
  TODO: 'neutral',
  IN_PROGRESS: 'info',
  DONE: 'success',
};

const categoryLabels: Record<WorkflowStatusCategory, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
};

/** Color is decorative; the status name and category are always present as text. */
export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return (
    <Badge variant={categoryVariants[status.category]}>
      <span
        className="inline-block size-2 shrink-0 rounded-full"
        style={{ backgroundColor: status.color ?? '#94a3b8' }}
        aria-hidden="true"
      />
      {status.name} · {categoryLabels[status.category]}
    </Badge>
  );
}

interface TaskStatusControlProps {
  workspaceId: string;
  projectId: string;
  task: Task;
  /** Write permission and an active project are already resolved by the caller. */
  canEdit: boolean;
}

interface StatusOption {
  id: string;
  name: string;
  category: WorkflowStatusCategory;
}

export function TaskStatusControl({
  workspaceId,
  projectId,
  task,
  canEdit,
}: TaskStatusControlProps) {
  const canChange = canEdit && task.archivedAt === null;
  const queryClient = useQueryClient();
  const selectId = useId();
  const errorId = `${selectId}-error`;
  const [pendingStatusId, setPendingStatusId] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const statusesQuery = useQuery({
    queryKey: ['workflow-statuses', workspaceId, projectId],
    queryFn: () => listWorkflowStatuses(workspaceId, projectId),
    enabled: canChange,
  });

  const mutation = useMutation({
    mutationFn: (statusId: string) => updateTask(workspaceId, projectId, task.id, { statusId }),
    onSuccess: async () => {
      setPendingStatusId(null);
      await invalidateTaskData(queryClient, workspaceId, projectId);
      toast.success('Task status updated.');
    },
    onError: (error: unknown) => {
      setPendingStatusId(null);
      const message = getProjectErrorMessage(error, 'Failed to update task status.');
      setFieldError(getProjectFieldErrors(error).statusId ?? message);
      toast.error(message);
    },
  });

  if (!canChange) {
    return <TaskStatusBadge status={task.status} />;
  }

  const activeStatuses = [...(statusesQuery.data?.items ?? [])]
    .filter((status) => status.isActive)
    .sort((a, b) => a.position - b.position);
  const options: StatusOption[] = activeStatuses.map((status) => ({
    id: status.id,
    name: status.name,
    category: status.category,
  }));
  if (!options.some((option) => option.id === task.statusId)) {
    options.unshift({
      id: task.status.id,
      name: task.status.name,
      category: task.status.category,
    });
  }

  const selectedStatusId = pendingStatusId ?? task.statusId;
  const isDisabled = mutation.isPending || statusesQuery.isLoading || statusesQuery.isError;

  return (
    <div className="space-y-1.5">
      <label htmlFor={selectId} className="block text-sm font-medium text-ink">
        Status
      </label>
      <select
        id={selectId}
        className="h-10 rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink shadow-sm transition-colors focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand focus-visible:outline-brand/70 disabled:cursor-not-allowed disabled:opacity-70"
        value={selectedStatusId}
        disabled={isDisabled}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={fieldError ? errorId : undefined}
        aria-busy={mutation.isPending || undefined}
        onChange={(event) => {
          const nextStatusId = event.target.value;
          if (!nextStatusId || nextStatusId === task.statusId || mutation.isPending) return;
          setPendingStatusId(nextStatusId);
          setFieldError(null);
          mutation.mutate(nextStatusId);
        }}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name} · {categoryLabels[option.category]}
          </option>
        ))}
      </select>
      {statusesQuery.isError ? (
        <p className="text-xs text-muted">Statuses could not be loaded. Try again later.</p>
      ) : null}
      {fieldError ? (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {fieldError}
        </p>
      ) : null}
      {mutation.isPending ? (
        <p role="status" className="text-xs text-muted">
          Updating status…
        </p>
      ) : null}
    </div>
  );
}
