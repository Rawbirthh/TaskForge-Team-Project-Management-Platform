import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useSearchParams } from 'react-router';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import {
  archiveProjectTemplate,
  listProjectTemplates,
  restoreProjectTemplate,
} from '@/features/project-templates/project-template-api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';

export function ProjectTemplatesPage() {
  const { selectedWorkspaceId } = useSelectedWorkspace();
  const [searchParams] = useSearchParams();
  const workspaceId = searchParams.get('workspaceId') ?? selectedWorkspaceId ?? undefined;
  const queryClient = useQueryClient();
  const [showArchived, setShowArchived] = useState(false);

  const templatesQuery = useQuery({
    queryKey: ['project-templates', workspaceId, showArchived ? 'all' : 'active'],
    queryFn: () =>
      listProjectTemplates(workspaceId!, {
        archived: showArchived ? 'all' : 'active',
        page: 1,
        limit: 50,
      }),
    enabled: Boolean(workspaceId),
  });

  const archiveMutation = useMutation({
    mutationFn: (templateId: string) => archiveProjectTemplate(workspaceId!, templateId),
    onSuccess: async () => {
      toast.success('Template archived.');
      await queryClient.invalidateQueries({ queryKey: ['project-templates', workspaceId] });
    },
    onError: () => toast.error('Could not archive template.'),
  });

  const restoreMutation = useMutation({
    mutationFn: (templateId: string) => restoreProjectTemplate(workspaceId!, templateId),
    onSuccess: async () => {
      toast.success('Template restored.');
      await queryClient.invalidateQueries({ queryKey: ['project-templates', workspaceId] });
    },
    onError: () => toast.error('Could not restore template.'),
  });

  if (!workspaceId) {
    return (
      <ErrorState
        title="Missing workspace"
        description="Select a workspace to manage project templates."
      />
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Project templates</h1>
          <p className="mt-1 text-sm text-muted">
            Reusable workspace templates for project structure, tasks, and checklists.
          </p>
        </div>
        <Button variant="secondary" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? 'Hide archived' : 'Show archived'}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Templates</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {templatesQuery.isLoading ? <LoadingState label="Loading templates…" /> : null}
          {templatesQuery.isError ? (
            <ErrorState
              title="Templates unavailable"
              description="Could not load project templates."
              onRetry={() => void templatesQuery.refetch()}
            />
          ) : null}
          {templatesQuery.data && templatesQuery.data.items.length === 0 ? (
            <EmptyState
              title="No templates"
              description="Create a template from a project via API or add one when creating projects later."
            />
          ) : null}
          {templatesQuery.data?.items.map((template) => (
            <div
              key={template.id}
              className="border-border flex items-center justify-between gap-4 rounded-md border bg-surface px-4 py-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-medium text-ink">{template.name}</p>
                  {template.archivedAt ? (
                    <span className="text-xs text-muted">(archived)</span>
                  ) : null}
                </div>
                <p className="text-xs text-muted">
                  {template.taskDefinitionCount} task definitions · {template.labelCount} labels
                </p>
                {template.description ? (
                  <p className="mt-1 text-sm text-muted">{template.description}</p>
                ) : null}
              </div>
              <div>
                {template.archivedAt ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={restoreMutation.isPending}
                    onClick={() => restoreMutation.mutate(template.id)}
                  >
                    Restore
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={archiveMutation.isPending}
                    onClick={() => archiveMutation.mutate(template.id)}
                  >
                    Archive
                  </Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
