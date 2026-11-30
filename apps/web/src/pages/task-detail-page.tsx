import { useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { getProject } from '@/features/projects/project-api';
import { getTask } from '@/features/projects/task-api';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { TaskDetail, TaskDetailSkeleton } from '@/components/tasks/task-detail';
import { buttonVariants } from '@/components/ui/button-variants';
import { ErrorState } from '@/components/ui/page-state';
import { ApiError } from '@/lib/api-client';

function isNotFound(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 404 ||
      error.code === 'TASK_NOT_FOUND' ||
      error.code === 'PROJECT_NOT_FOUND' ||
      error.code === 'WORKSPACE_NOT_FOUND')
  );
}

function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.code === 'FORBIDDEN');
}

interface TaskStatePanelProps {
  title: string;
  description: string;
  backHref: string;
}

function TaskStatePanel({ title, description, backHref }: TaskStatePanelProps) {
  return (
    <div role="alert" className="space-y-3 rounded-lg border border-line bg-surface p-6">
      <h1 className="text-xl font-semibold text-ink">{title}</h1>
      <p className="text-sm text-muted">{description}</p>
      <Link to={backHref} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
        Back to project
      </Link>
    </div>
  );
}

export function TaskDetailPage() {
  const { projectId, taskId } = useParams<{ projectId: string; taskId: string }>();
  const [searchParams] = useSearchParams();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();

  // A workspaceId in the URL makes deep links reliable; selection remains navigation state.
  const routeWorkspaceId = searchParams.get('workspaceId');
  const workspaceId = routeWorkspaceId ?? selectedWorkspaceId ?? undefined;

  useEffect(() => {
    if (routeWorkspaceId && routeWorkspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(routeWorkspaceId);
    }
  }, [routeWorkspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  const taskQuery = useQuery({
    queryKey: ['task', workspaceId, projectId, taskId],
    queryFn: () => getTask(workspaceId!, projectId!, taskId!),
    enabled: Boolean(workspaceId && projectId && taskId),
  });

  const projectQuery = useQuery({
    queryKey: ['project', workspaceId, projectId],
    queryFn: () => getProject(workspaceId!, projectId!),
    enabled: Boolean(workspaceId && projectId),
  });

  if (!workspaceId || !projectId || !taskId) {
    return <ErrorState title="Missing task" description="Open a task from its project." />;
  }

  const backHref = `/app/projects/${projectId}?workspaceId=${encodeURIComponent(workspaceId)}`;

  if (taskQuery.isLoading || projectQuery.isLoading) {
    return <TaskDetailSkeleton />;
  }

  const queryError = taskQuery.error ?? projectQuery.error;
  if (queryError) {
    if (isNotFound(queryError)) {
      return (
        <TaskStatePanel
          title="Task not found"
          description="This task may have been removed, or you may not have access to its project."
          backHref={backHref}
        />
      );
    }
    if (isForbidden(queryError)) {
      return (
        <TaskStatePanel
          title="Permission denied"
          description="You do not have access to this task."
          backHref={backHref}
        />
      );
    }
    return (
      <ErrorState
        title="Could not load task"
        description={getProjectErrorMessage(queryError, 'The request could not be completed.')}
        onRetry={() => {
          void taskQuery.refetch();
          void projectQuery.refetch();
        }}
      />
    );
  }

  if (!taskQuery.data || !projectQuery.data) {
    return (
      <ErrorState
        title="Could not load task"
        description="No task data was returned. Please try again."
        onRetry={() => {
          void taskQuery.refetch();
          void projectQuery.refetch();
        }}
      />
    );
  }

  const task = taskQuery.data.task;
  const { project, access } = projectQuery.data;
  const isProjectArchived = project.status === 'ARCHIVED' || project.archivedAt !== null;

  return (
    <section className="space-y-6">
      <div>
        <Link to={backHref} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          Back to project
        </Link>
      </div>
      <TaskDetail
        task={task}
        workspaceId={workspaceId}
        projectId={projectId}
        access={access}
        isProjectArchived={isProjectArchived}
      />
    </section>
  );
}
