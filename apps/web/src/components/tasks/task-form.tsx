import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { createTask, updateTask } from '@/features/projects/task-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import {
  getProjectErrorMessage,
  getProjectFieldErrors,
} from '@/features/projects/project-form-utils';
import { invalidateTaskData } from '@/components/tasks/task-utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { CreateTaskInput, Task, UpdateTaskInput } from '@/types/task';

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 5000;

interface TaskFormProps {
  workspaceId: string;
  projectId: string;
  /** Present in edit mode; omitted for creation. */
  task?: Task | undefined;
  triggerLabel?: string;
  submitLabel?: string;
}

export function TaskForm({
  workspaceId,
  projectId,
  task,
  triggerLabel,
  submitLabel,
}: TaskFormProps) {
  const isEdit = task !== undefined;
  const taskId = task?.id ?? '';
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const formId = useId();
  const submittingRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [statusId, setStatusId] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const statusesQuery = useQuery({
    queryKey: ['workflow-statuses', workspaceId, projectId],
    queryFn: () => listWorkflowStatuses(workspaceId, projectId),
    enabled: open,
  });

  // Draft state is local UI state; reset it synchronously when the dialog opens.
  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setTitle(task?.title ?? '');
      setDescription(task?.description ?? '');
      setStatusId(task?.statusId ?? '');
      setFieldErrors({});
      setFormError(null);
    }
    setOpen(nextOpen);
  }

  async function handleSuccess(result: { task: Task }) {
    setOpen(false);
    await invalidateTaskData(queryClient, workspaceId, projectId);
    toast.success(isEdit ? 'Task saved.' : 'Task created.');
    if (!isEdit) {
      const detailUrl = `/app/projects/${projectId}/tasks/${result.task.id}?workspaceId=${encodeURIComponent(workspaceId)}`;
      void navigate(detailUrl);
    }
  }

  function handleError(error: unknown) {
    const fallback = isEdit ? 'Failed to save task.' : 'Failed to create task.';
    const message = getProjectErrorMessage(error, fallback);
    setFormError(message);
    setFieldErrors(getProjectFieldErrors(error));
    toast.error(message);
  }

  const createMutation = useMutation({
    mutationFn: (input: CreateTaskInput) => createTask(workspaceId, projectId, input),
    onSuccess: (result) => handleSuccess(result),
    onError: handleError,
    onSettled: () => {
      submittingRef.current = false;
    },
  });

  const updateMutation = useMutation({
    mutationFn: (input: UpdateTaskInput) => updateTask(workspaceId, projectId, taskId, input),
    onSuccess: (result) => handleSuccess(result),
    onError: handleError,
    onSettled: () => {
      submittingRef.current = false;
    },
  });

  const isPending = createMutation.isPending || updateMutation.isPending;
  const activeStatuses = [...(statusesQuery.data?.items ?? [])]
    .filter((status) => status.isActive)
    .sort((a, b) => a.position - b.position);
  const defaultStatus =
    activeStatuses.find((status) => status.category === 'TODO') ?? activeStatuses[0] ?? undefined;
  // Create preselects the first active TODO by position; edit keeps the stored status.
  const selectedStatusId =
    statusId || (isEdit ? (task?.statusId ?? '') : (defaultStatus?.id ?? ''));
  const titleErrorId = `${formId}-title-error`;
  const descriptionErrorId = `${formId}-description-error`;
  const statusErrorId = `${formId}-status-error`;
  const formErrorId = `${formId}-form-error`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || isPending) return;

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const nextErrors: Record<string, string> = {};
    if (!trimmedTitle) nextErrors.title = 'Title is required.';
    else if (trimmedTitle.length > TITLE_MAX)
      nextErrors.title = `Title must be at most ${TITLE_MAX} characters.`;
    if (trimmedDescription.length > DESCRIPTION_MAX) {
      nextErrors.description = `Description must be at most ${DESCRIPTION_MAX} characters.`;
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    // One mutation per click: the ref guard covers rapid double submissions.
    submittingRef.current = true;
    if (isEdit) {
      const input: UpdateTaskInput = {
        title: trimmedTitle,
        description: trimmedDescription || null,
      };
      if (selectedStatusId) input.statusId = selectedStatusId;
      updateMutation.mutate(input);
    } else {
      const input: CreateTaskInput = { title: trimmedTitle };
      if (trimmedDescription) input.description = trimmedDescription;
      if (selectedStatusId) input.statusId = selectedStatusId;
      createMutation.mutate(input);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant={isEdit ? 'secondary' : 'primary'}>
          {triggerLabel ?? (isEdit ? 'Edit task' : 'New task')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit task' : 'New task'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update the task title, description, or workflow status.'
              : 'Create a task in this project. A key and default status are assigned by the server.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="space-y-4"
          aria-describedby={formError ? formErrorId : undefined}
        >
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-title`} className="block text-sm font-medium text-ink">
              Title
            </label>
            <Input
              id={`${formId}-title`}
              value={title}
              maxLength={TITLE_MAX}
              required
              aria-invalid={fieldErrors.title ? true : undefined}
              aria-describedby={fieldErrors.title ? titleErrorId : undefined}
              onChange={(event) => setTitle(event.target.value)}
            />
            {fieldErrors.title ? (
              <p id={titleErrorId} role="alert" className="text-sm text-red-600">
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${formId}-description`} className="block text-sm font-medium text-ink">
              Description
            </label>
            <textarea
              id={`${formId}-description`}
              className="min-h-24 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink shadow-sm placeholder:text-muted/70 focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand aria-[invalid=true]:border-red-500"
              value={description}
              maxLength={DESCRIPTION_MAX}
              rows={4}
              aria-invalid={fieldErrors.description ? true : undefined}
              aria-describedby={fieldErrors.description ? descriptionErrorId : undefined}
              onChange={(event) => setDescription(event.target.value)}
            />
            {fieldErrors.description ? (
              <p id={descriptionErrorId} role="alert" className="text-sm text-red-600">
                {fieldErrors.description}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${formId}-status`} className="block text-sm font-medium text-ink">
              Status
            </label>
            <select
              id={`${formId}-status`}
              className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink shadow-sm focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-70"
              value={selectedStatusId}
              disabled={statusesQuery.isLoading || isPending}
              aria-invalid={fieldErrors.statusId ? true : undefined}
              aria-describedby={fieldErrors.statusId ? statusErrorId : undefined}
              onChange={(event) => setStatusId(event.target.value)}
            >
              {activeStatuses.length === 0 && !isEdit ? (
                <option value="">Default status</option>
              ) : null}
              {activeStatuses.map((status) => (
                <option key={status.id} value={status.id}>
                  {status.name}
                </option>
              ))}
              {isEdit && task && !activeStatuses.some((status) => status.id === task.statusId) ? (
                <option value={task.status.id}>{task.status.name} (inactive)</option>
              ) : null}
            </select>
            {statusesQuery.isError ? (
              <p className="text-xs text-muted">
                Statuses could not be loaded; the server will choose the default.
              </p>
            ) : null}
            {fieldErrors.statusId ? (
              <p id={statusErrorId} role="alert" className="text-sm text-red-600">
                {fieldErrors.statusId}
              </p>
            ) : null}
          </div>

          {formError ? (
            <p id={formErrorId} role="alert" className="text-sm text-red-600">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isPending} disabled={!title.trim() || isPending}>
              {submitLabel ?? (isEdit ? 'Save task' : 'Create task')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
