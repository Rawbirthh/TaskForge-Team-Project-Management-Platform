import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import {
  archiveProject,
  getProjectOverview,
  restoreProject,
  updateProject,
} from '@/features/projects/project-api';
import { createTemplateFromProject } from '@/features/project-templates/project-template-api';
import { ProjectAccessBadge } from '@/components/projects/project-access-badge';
import { ProjectForm } from '@/components/projects/project-form';
import { ProjectActivityFeed } from '@/components/projects/project-activity-feed';
import { ProjectAnalyticsPanel } from '@/components/analytics/project-analytics-panel';
import { ProjectMilestonesPanel } from '@/components/projects/project-milestones-panel';
import { RecurringTasksPanel } from '@/components/projects/recurring-tasks-panel';
import { ProjectLabelsPanel } from '@/components/projects/project-labels-panel';
import { ProjectMembersPanel } from '@/components/projects/project-members-panel';
import { TaskForm } from '@/components/tasks/task-form';
import { canWriteTasks } from '@/components/tasks/task-utils';
import { WorkflowStatusesPanel } from '@/components/projects/workflow-statuses-panel';
import {
  getProjectErrorMessage,
  getProjectFieldErrors,
  type ProjectFormValues,
} from '@/features/projects/project-form-utils';
import { ProjectStatusBadge, ProjectVisibilityBadge } from '@/components/projects/project-badges';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState, LoadingState } from '@/components/ui/page-state';
import type { EditableProjectStatus, UpdateProjectInput } from '@/types/project';

type LifecycleAction = 'archive' | 'restore' | EditableProjectStatus;

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // A workspaceId in the URL makes deep links reliable; selection remains navigation state.
  const routeWorkspaceId = searchParams.get('workspaceId');
  const workspaceId = routeWorkspaceId ?? selectedWorkspaceId ?? undefined;

  useEffect(() => {
    if (routeWorkspaceId && routeWorkspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(routeWorkspaceId);
    }
  }, [routeWorkspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  const overviewQuery = useQuery({
    queryKey: ['project-overview', workspaceId, projectId],
    queryFn: () => getProjectOverview(workspaceId!, projectId!),
    enabled: Boolean(workspaceId && projectId),
  });

  async function invalidateProject() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['project-overview', workspaceId, projectId] }),
      queryClient.invalidateQueries({ queryKey: ['project', workspaceId, projectId] }),
      queryClient.invalidateQueries({ queryKey: ['projects', workspaceId] }),
    ]);
  }

  const updateMutation = useMutation({
    mutationFn: (input: UpdateProjectInput) => updateProject(workspaceId!, projectId!, input),
    onSuccess: async () => {
      setUpdateError(null);
      setFieldErrors({});
      await invalidateProject();
      toast.success('Project saved.');
    },
    onError: (error: unknown) => {
      setUpdateError(getProjectErrorMessage(error, 'Failed to save project.'));
      setFieldErrors(getProjectFieldErrors(error));
      toast.error(getProjectErrorMessage(error, 'Failed to save project.'));
    },
  });

  const lifecycleMutation = useMutation({
    mutationFn: (action: LifecycleAction) => {
      if (action === 'archive') return archiveProject(workspaceId!, projectId!);
      if (action === 'restore') return restoreProject(workspaceId!, projectId!);
      return updateProject(workspaceId!, projectId!, { status: action });
    },
    onSuccess: async (_result, action) => {
      await invalidateProject();
      toast.success(action === 'archive' ? 'Project archived.' : 'Project updated.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to update project.'));
    },
  });

  const saveTemplateMutation = useMutation({
    mutationFn: (name: string) =>
      createTemplateFromProject(workspaceId!, { sourceProjectId: projectId!, name }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['project-templates', workspaceId] });
      toast.success('Template saved.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to save template.'));
    },
  });

  if (!workspaceId || !projectId) {
    return (
      <ErrorState title="Missing project" description="Open a project from the project list." />
    );
  }

  if (overviewQuery.isLoading) {
    return <LoadingState label="Loading project…" />;
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <ErrorState
        title="Project not found"
        description="This project may be unavailable or you may not have access."
        onRetry={() => void overviewQuery.refetch()}
      />
    );
  }

  const overview = overviewQuery.data.overview;
  const project = overview.project;
  const access = overview.access;
  const memberSummary = overview.memberSummary;
  const taskSummary = overview.taskSummary;
  const canManage = access.canManageProject;
  const canManageMembers = access.canManageMembers;
  const canCreateTask = canWriteTasks(access);
  const isArchived = project.status === 'ARCHIVED';

  const initialValues: ProjectFormValues = {
    key: project.key,
    name: project.name,
    description: project.description ?? '',
    visibility: project.visibility,
    startDate: project.startDate ?? '',
    targetDate: project.targetDate ?? '',
    status: project.status === 'ARCHIVED' ? 'ACTIVE' : project.status,
  };

  function handleSave(values: ProjectFormValues) {
    const input: UpdateProjectInput = {
      name: values.name.trim(),
      visibility: values.visibility,
      status: values.status,
      description: values.description.trim() ? values.description.trim() : null,
      startDate: values.startDate || null,
      targetDate: values.targetDate || null,
    };
    updateMutation.mutate(input);
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{project.name}</h1>
          <p className="mt-1 text-sm text-muted">
            <span className="font-mono">{project.key}</span> · Created by{' '}
            {project.createdBy.displayName} · Updated {project.updatedAt}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProjectStatusBadge status={project.status} />
          <ProjectVisibilityBadge visibility={project.visibility} />
          <ProjectAccessBadge access={access} />
          <Link
            to={`/app/projects?workspaceId=${encodeURIComponent(workspaceId)}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Back to projects
          </Link>
        </div>
      </div>

      {isArchived ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
          <p>This project is archived and read-only.</p>
          {canManage ? (
            <Button
              size="sm"
              disabled={lifecycleMutation.isPending}
              onClick={() => lifecycleMutation.mutate('restore')}
            >
              Restore project
            </Button>
          ) : null}
        </div>
      ) : null}

      {canManage && !isArchived ? (
        <Card>
          <CardHeader>
            <CardTitle>Lifecycle</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={saveTemplateMutation.isPending}
              onClick={() => {
                const name = window.prompt('Template name', `${project.name} template`);
                if (!name?.trim()) return;
                saveTemplateMutation.mutate(name.trim());
              }}
            >
              {saveTemplateMutation.isPending ? 'Saving template…' : 'Save as template'}
            </Button>
            {project.status !== 'ACTIVE' ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={lifecycleMutation.isPending}
                onClick={() => lifecycleMutation.mutate('ACTIVE')}
              >
                Reopen
              </Button>
            ) : null}
            {project.status !== 'PAUSED' ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={lifecycleMutation.isPending}
                onClick={() => lifecycleMutation.mutate('PAUSED')}
              >
                Pause
              </Button>
            ) : null}
            {project.status !== 'COMPLETED' ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={lifecycleMutation.isPending}
                onClick={() => lifecycleMutation.mutate('COMPLETED')}
              >
                Complete
              </Button>
            ) : null}
            <Button
              variant="danger"
              size="sm"
              disabled={lifecycleMutation.isPending}
              onClick={() => lifecycleMutation.mutate('archive')}
            >
              Archive
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {canManage && !isArchived ? (
        <Card>
          <CardHeader>
            <CardTitle>Project details</CardTitle>
          </CardHeader>
          <CardContent>
            <ProjectForm
              key={`${project.id}-${project.updatedAt}`}
              initialValues={initialValues}
              isKeyEditable={false}
              isPending={updateMutation.isPending}
              submitLabel="Save project"
              error={updateError}
              fieldErrors={fieldErrors}
              onSubmit={handleSave}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>{memberSummary.activeTotal} active members</p>
          <ul className="list-disc pl-5 text-muted">
            <li>Managers: {memberSummary.byRole.MANAGER}</li>
            <li>Contributors: {memberSummary.byRole.CONTRIBUTOR}</li>
            <li>Viewers: {memberSummary.byRole.VIEWER}</li>
          </ul>
          {memberSummary.removedTotal > 0 ? (
            <p className="text-muted">{memberSummary.removedTotal} removed</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Tasks</CardTitle>
          {canCreateTask && !isArchived ? (
            <TaskForm workspaceId={workspaceId} projectId={projectId} />
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {taskSummary.available ? (
            <>
              <div className="flex flex-wrap gap-4">
                <span>{taskSummary.total} active tasks</span>
                <span className="text-muted">{taskSummary.overdue} overdue</span>
                <span className="text-muted">{taskSummary.dueSoon} due soon</span>
              </div>
              {Object.keys(taskSummary.byStatus).length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label="Tasks by status">
                  {Object.entries(taskSummary.byStatus).map(([status, count]) => (
                    <li
                      key={status}
                      className="rounded-full border border-line px-2 py-0.5 text-xs text-muted"
                    >
                      {status}: {count}
                    </li>
                  ))}
                </ul>
              ) : null}
              <Link
                to={`/app/projects/${projectId}/tasks?workspaceId=${encodeURIComponent(workspaceId)}`}
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                View all tasks
              </Link>
            </>
          ) : (
            <p className="text-muted">Tasks are not available yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Project navigation</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Link
            to={`/app/projects/${projectId}/board?workspaceId=${encodeURIComponent(workspaceId)}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Board
          </Link>
          <Link
            to={`/app/projects/${projectId}/tasks?workspaceId=${encodeURIComponent(workspaceId)}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Task list
          </Link>
          <Link
            to={`/app/projects/${projectId}/calendar`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Calendar
          </Link>
          <a
            href="#project-activity"
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Activity
          </a>
          <Button variant="secondary" size="sm" disabled aria-disabled="true">
            Settings (coming soon)
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Next steps</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted">
          <ul className="list-disc pl-5">
            {canManageMembers ? <li>Add project members using the panel below.</li> : null}
            {canManage ? <li>Refine project details, lifecycle, and dates.</li> : null}
            <li>Search, filter, and sort tasks from the task list.</li>
            <li>Review recent project and task changes in the activity feed below.</li>
          </ul>
        </CardContent>
      </Card>

      <ProjectMilestonesPanel
        workspaceId={workspaceId}
        projectId={projectId}
        canManage={canManage}
        isArchivedProject={isArchived}
      />

      <RecurringTasksPanel
        workspaceId={workspaceId}
        projectId={projectId}
        canManage={canManage}
        isArchivedProject={isArchived}
      />

      <section id="project-activity" aria-label="Project activity feed">
        <ProjectAnalyticsPanel
          workspaceId={workspaceId}
          projectId={projectId}
          canRead={access.canRead}
        />
        <ProjectActivityFeed workspaceId={workspaceId} projectId={projectId} />
      </section>

      <WorkflowStatusesPanel
        workspaceId={workspaceId}
        projectId={projectId}
        canManage={canManage}
        isArchived={isArchived}
      />

      {canManage ? (
        <ProjectLabelsPanel
          workspaceId={workspaceId}
          projectId={projectId}
          canManage={canManage}
          isArchived={isArchived}
        />
      ) : null}

      <ProjectMembersPanel
        workspaceId={workspaceId}
        projectId={projectId}
        canManage={canManageMembers}
        workspaceRole={access.workspaceRole}
      />
    </section>
  );
}
