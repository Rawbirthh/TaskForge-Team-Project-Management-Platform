import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { listProjectLabels } from '@/features/projects/project-label-api';
import { listProjectMembers } from '@/features/projects/project-membership-api';
import { createTask, updateTask } from '@/features/projects/task-api';
import { listWorkflowStatuses } from '@/features/projects/workflow-status-api';
import { listMilestones } from '@/features/projects/milestone-api';
import {
  getProjectErrorMessage,
  getProjectFieldErrors,
} from '@/features/projects/project-form-utils';
import { TASK_PRIORITIES, TASK_PRIORITY_LABELS } from '@/components/tasks/task-priority';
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
import type { CreateTaskInput, Task, TaskPriority, UpdateTaskInput } from '@/types/task';

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 5000;
const LABELS_MAX = 20;
const MEMBERS_LIMIT = 50;
const LABELS_LIMIT = 50;

const selectClass =
  'h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink transition-colors focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70 shadow-sm focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-70';

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

interface TaskFormProps {
  workspaceId: string;
  projectId: string;
  /** Present in edit mode; omitted for creation. */
  task?: Task | undefined;
  /** When set, creates a subtask under this parent task. */
  parentTaskId?: string | undefined;
  triggerLabel?: string;
  submitLabel?: string;
}

export function TaskForm({
  workspaceId,
  projectId,
  task,
  parentTaskId,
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
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [estimate, setEstimate] = useState('');
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [milestoneId, setMilestoneId] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const statusesQuery = useQuery({
    queryKey: ['workflow-statuses', workspaceId, projectId],
    queryFn: () => listWorkflowStatuses(workspaceId, projectId),
    enabled: open,
  });

  // The project-member DTO exposes project role but not workspace role. We
  // exclude project VIEWERs (read-only) client-side; server still enforces
  // eligibility (active non-guest member with task-write access).
  const membersQuery = useQuery({
    queryKey: ['project-members', workspaceId, projectId, { status: 'ACTIVE', page: 1 }],
    queryFn: () =>
      listProjectMembers(workspaceId, projectId, 1, MEMBERS_LIMIT, { status: 'ACTIVE' }),
    enabled: open,
  });

  const labelsQuery = useQuery({
    queryKey: ['project-labels', workspaceId, projectId, { page: 1, limit: LABELS_LIMIT }],
    queryFn: () => listProjectLabels(workspaceId, projectId, { page: 1, limit: LABELS_LIMIT }),
    enabled: open,
  });

  const milestonesQuery = useQuery({
    queryKey: ['project-milestones', workspaceId, projectId, { page: 1, limit: 50, status: 'ALL' }],
    queryFn: () => listMilestones(workspaceId, projectId, { page: 1, limit: 50, status: 'ALL' }),
    enabled: open,
  });

  // Draft state is local UI state; reset it synchronously when the dialog opens.
  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setTitle(task?.title ?? '');
      setDescription(task?.description ?? '');
      setStatusId(task?.statusId ?? '');
      setAssigneeId(task?.assigneeId ?? '');
      setPriority(task?.priority ?? 'MEDIUM');
      setStartDate(task?.startDate ?? '');
      setDueDate(task?.dueDate ?? '');
      setEstimate(task?.estimate === null || task === undefined ? '' : String(task.estimate));
      setLabelIds(task?.labels.map((label) => label.id) ?? []);
      setMilestoneId(task?.milestoneId ?? '');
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
  const isSubtaskCreate = !isEdit && Boolean(parentTaskId);
  const activeStatuses = [...(statusesQuery.data?.items ?? [])]
    .filter((status) => status.isActive)
    .sort((a, b) => a.position - b.position);
  const defaultStatus =
    activeStatuses.find((status) => status.category === 'TODO') ?? activeStatuses[0] ?? undefined;
  // Create preselects the first active TODO by position; edit keeps the stored status.
  const selectedStatusId =
    statusId || (isEdit ? (task?.statusId ?? '') : (defaultStatus?.id ?? ''));
  const activeMembers = (membersQuery.data?.items ?? []).filter(
    (member) => member.status === 'ACTIVE' && member.role !== 'VIEWER',
  );
  const availableLabels = labelsQuery.data?.items ?? [];
  const titleErrorId = `${formId}-title-error`;
  const descriptionErrorId = `${formId}-description-error`;
  const statusErrorId = `${formId}-status-error`;
  const assigneeErrorId = `${formId}-assignee-error`;
  const priorityErrorId = `${formId}-priority-error`;
  const startDateErrorId = `${formId}-start-date-error`;
  const dueDateErrorId = `${formId}-due-date-error`;
  const estimateErrorId = `${formId}-estimate-error`;
  const labelsErrorId = `${formId}-labels-error`;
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
    if (!TASK_PRIORITIES.includes(priority)) nextErrors.priority = 'Choose a valid priority.';
    if (startDate && !isCalendarDate(startDate))
      nextErrors.startDate = 'Use a valid calendar date.';
    if (dueDate && !isCalendarDate(dueDate)) nextErrors.dueDate = 'Use a valid calendar date.';
    if (
      startDate &&
      dueDate &&
      isCalendarDate(startDate) &&
      isCalendarDate(dueDate) &&
      startDate > dueDate
    ) {
      nextErrors.dueDate = 'Due date must not be before the start date.';
    }
    const trimmedEstimate = estimate.trim();
    const estimateValue = trimmedEstimate === '' ? null : Number(trimmedEstimate);
    if (
      trimmedEstimate !== '' &&
      estimateValue !== null &&
      (!Number.isInteger(estimateValue) || estimateValue < 0 || estimateValue > 100)
    ) {
      nextErrors.estimate = 'Estimate must be a whole number from 0 to 100.';
    }
    if (labelIds.length > LABELS_MAX) nextErrors.labelIds = `Choose at most ${LABELS_MAX} labels.`;
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    // One mutation per click: the ref guard covers rapid double submissions.
    submittingRef.current = true;
    if (isEdit) {
      // Explicit nulls/[] clear previously stored metadata on PATCH.
      const input: UpdateTaskInput = {
        title: trimmedTitle,
        description: trimmedDescription || null,
        priority,
        startDate: startDate || null,
        dueDate: dueDate || null,
        estimate: estimateValue,
        labelIds,
      };
      // A historical assignee may no longer be eligible. Only send this field
      // when it actually changed, so editing unrelated metadata still works.
      if (assigneeId !== (task?.assigneeId ?? '')) input.assigneeId = assigneeId || null;
      if (selectedStatusId) input.statusId = selectedStatusId;
      if (milestoneId !== (task?.milestoneId ?? '')) input.milestoneId = milestoneId || null;
      updateMutation.mutate(input);
    } else {
      const input: CreateTaskInput = { title: trimmedTitle, priority };
      if (trimmedDescription) input.description = trimmedDescription;
      if (selectedStatusId) input.statusId = selectedStatusId;
      if (assigneeId) input.assigneeId = assigneeId;
      if (startDate) input.startDate = startDate;
      if (dueDate) input.dueDate = dueDate;
      if (estimateValue !== null) input.estimate = estimateValue;
      if (labelIds.length > 0) input.labelIds = labelIds;
      if (milestoneId) input.milestoneId = milestoneId;
      if (parentTaskId) input.parentTaskId = parentTaskId;
      createMutation.mutate(input);
    }
  }

  function toggleLabel(labelId: string) {
    setLabelIds((current) =>
      current.includes(labelId) ? current.filter((id) => id !== labelId) : [...current, labelId],
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant={isEdit ? 'secondary' : 'primary'}>
          {triggerLabel ?? (isEdit ? 'Edit task' : isSubtaskCreate ? 'Add subtask' : 'New task')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? 'Edit task' : isSubtaskCreate ? 'Add subtask' : 'New task'}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update the task details, ownership, priority, dates, estimate, and labels.'
              : isSubtaskCreate
                ? 'Create a subtask under this parent task. It follows the normal task lifecycle.'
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
              <p id={titleErrorId} role="alert" className="text-sm text-danger">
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
              className="min-h-24 w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.02)] transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70 aria-[invalid=true]:border-danger"
              value={description}
              maxLength={DESCRIPTION_MAX}
              rows={4}
              aria-invalid={fieldErrors.description ? true : undefined}
              aria-describedby={fieldErrors.description ? descriptionErrorId : undefined}
              onChange={(event) => setDescription(event.target.value)}
            />
            {fieldErrors.description ? (
              <p id={descriptionErrorId} role="alert" className="text-sm text-danger">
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
              className={selectClass}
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
              <p id={statusErrorId} role="alert" className="text-sm text-danger">
                {fieldErrors.statusId}
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={`${formId}-assignee`} className="block text-sm font-medium text-ink">
                Assignee
              </label>
              <select
                id={`${formId}-assignee`}
                className={selectClass}
                value={assigneeId}
                disabled={membersQuery.isLoading || isPending}
                aria-invalid={fieldErrors.assigneeId ? true : undefined}
                aria-describedby={fieldErrors.assigneeId ? assigneeErrorId : undefined}
                onChange={(event) => setAssigneeId(event.target.value)}
              >
                <option value="">Unassigned</option>
                {activeMembers.map((member) => (
                  <option key={member.id} value={member.user.id}>
                    {member.user.displayName}
                  </option>
                ))}
              </select>
              {membersQuery.isError ? (
                <p className="text-xs text-muted">Members could not be loaded.</p>
              ) : null}
              {fieldErrors.assigneeId ? (
                <p id={assigneeErrorId} role="alert" className="text-sm text-danger">
                  {fieldErrors.assigneeId}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`${formId}-priority`} className="block text-sm font-medium text-ink">
                Priority
              </label>
              <select
                id={`${formId}-priority`}
                className={selectClass}
                value={priority}
                disabled={isPending}
                aria-invalid={fieldErrors.priority ? true : undefined}
                aria-describedby={fieldErrors.priority ? priorityErrorId : undefined}
                onChange={(event) => setPriority(event.target.value as TaskPriority)}
              >
                {TASK_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {TASK_PRIORITY_LABELS[value]}
                  </option>
                ))}
              </select>
              {fieldErrors.priority ? (
                <p id={priorityErrorId} role="alert" className="text-sm text-danger">
                  {fieldErrors.priority}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label
                htmlFor={`${formId}-start-date`}
                className="block text-sm font-medium text-ink"
              >
                Start date
              </label>
              <Input
                id={`${formId}-start-date`}
                type="date"
                value={startDate}
                disabled={isPending}
                aria-invalid={fieldErrors.startDate ? true : undefined}
                aria-describedby={fieldErrors.startDate ? startDateErrorId : undefined}
                onChange={(event) => setStartDate(event.target.value)}
              />
              {fieldErrors.startDate ? (
                <p id={startDateErrorId} role="alert" className="text-sm text-danger">
                  {fieldErrors.startDate}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${formId}-due-date`} className="block text-sm font-medium text-ink">
                Due date
              </label>
              <Input
                id={`${formId}-due-date`}
                type="date"
                value={dueDate}
                disabled={isPending}
                aria-invalid={fieldErrors.dueDate ? true : undefined}
                aria-describedby={fieldErrors.dueDate ? dueDateErrorId : undefined}
                onChange={(event) => setDueDate(event.target.value)}
              />
              {fieldErrors.dueDate ? (
                <p id={dueDateErrorId} role="alert" className="text-sm text-danger">
                  {fieldErrors.dueDate}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${formId}-estimate`} className="block text-sm font-medium text-ink">
                Estimate
              </label>
              <Input
                id={`${formId}-estimate`}
                type="number"
                min={0}
                max={100}
                step={1}
                inputMode="numeric"
                value={estimate}
                disabled={isPending}
                aria-invalid={fieldErrors.estimate ? true : undefined}
                aria-describedby={fieldErrors.estimate ? estimateErrorId : undefined}
                onChange={(event) => setEstimate(event.target.value)}
              />
              <p className="text-xs text-muted">Story points, 0–100.</p>
              {fieldErrors.estimate ? (
                <p id={estimateErrorId} role="alert" className="text-sm text-danger">
                  {fieldErrors.estimate}
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${formId}-milestone`} className="block text-sm font-medium text-ink">
              Milestone
            </label>
            <select
              id={`${formId}-milestone`}
              value={milestoneId}
              disabled={isPending}
              onChange={(event) => setMilestoneId(event.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink transition-colors focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
              aria-invalid={fieldErrors.milestoneId ? true : undefined}
              aria-describedby={fieldErrors.milestoneId ? `${formId}-milestone-error` : undefined}
            >
              <option value="">No milestone</option>
              {(milestonesQuery.data?.items ?? [])
                .filter((m) => m.status === 'OPEN' || m.id === (task?.milestoneId ?? ''))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.status !== 'OPEN' ? ` (${m.status.toLowerCase()})` : ''}
                  </option>
                ))}
            </select>
            {fieldErrors.milestoneId ? (
              <p id={`${formId}-milestone-error`} role="alert" className="text-sm text-danger">
                {fieldErrors.milestoneId}
              </p>
            ) : null}
          </div>

          <fieldset
            className="space-y-2"
            aria-invalid={fieldErrors.labelIds ? true : undefined}
            aria-describedby={fieldErrors.labelIds ? labelsErrorId : undefined}
          >
            <legend className="text-sm font-medium text-ink">Labels</legend>
            {labelsQuery.isError ? (
              <p className="text-xs text-muted">Labels could not be loaded.</p>
            ) : null}
            {availableLabels.length === 0 && !labelsQuery.isLoading ? (
              <p className="text-xs text-muted">No labels yet for this project.</p>
            ) : (
              <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
                {availableLabels.map((label) => (
                  <div key={label.id} className="flex items-center gap-2">
                    <input
                      id={`${formId}-label-${label.id}`}
                      type="checkbox"
                      className="size-4 rounded border-line accent-brand"
                      checked={labelIds.includes(label.id)}
                      disabled={isPending}
                      onChange={() => toggleLabel(label.id)}
                    />
                    <label htmlFor={`${formId}-label-${label.id}`} className="text-sm text-ink">
                      {label.name}
                    </label>
                  </div>
                ))}
              </div>
            )}
            {fieldErrors.labelIds ? (
              <p id={labelsErrorId} role="alert" className="text-sm text-danger">
                {fieldErrors.labelIds}
              </p>
            ) : null}
          </fieldset>

          {formError ? (
            <p id={formErrorId} role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isPending} disabled={!title.trim() || isPending}>
              {submitLabel ??
                (isEdit ? 'Save task' : isSubtaskCreate ? 'Create subtask' : 'Create task')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
