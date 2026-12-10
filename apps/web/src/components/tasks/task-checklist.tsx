import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';
import {
  createTaskChecklistItem,
  deleteTaskChecklistItem,
  getTaskChecklist,
  updateTaskChecklistItem,
} from '@/features/tasks/task-checklist-api';

interface TaskChecklistProps {
  workspaceId: string;
  projectId: string;
  taskId: string;
  canEdit: boolean;
}

export function TaskChecklist({ workspaceId, projectId, taskId, canEdit }: TaskChecklistProps) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const queryKey = ['task-checklist', workspaceId, projectId, taskId];

  const checklistQuery = useQuery({
    queryKey,
    queryFn: () => getTaskChecklist(workspaceId, projectId, taskId),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey });
  };

  const addMutation = useMutation({
    mutationFn: (value: string) => createTaskChecklistItem(workspaceId, projectId, taskId, value),
    onSuccess: async () => {
      setText('');
      await invalidate();
    },
    onError: () => toast.error('Could not add checklist item.'),
  });

  const toggleMutation = useMutation({
    mutationFn: (args: { itemId: string; isCompleted: boolean }) =>
      updateTaskChecklistItem(workspaceId, projectId, taskId, args.itemId, {
        isCompleted: args.isCompleted,
      }),
    onSuccess: invalidate,
    onError: () => toast.error('Could not update checklist item.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (itemId: string) => deleteTaskChecklistItem(workspaceId, projectId, taskId, itemId),
    onSuccess: invalidate,
    onError: () => toast.error('Could not delete checklist item.'),
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle>Checklist</CardTitle>
            <p className="mt-1 text-xs text-muted">
              {checklistQuery.data
                ? `${checklistQuery.data.summary.completed}/${checklistQuery.data.summary.total} completed`
                : 'Track small execution steps for this task.'}
            </p>
          </div>
          <CheckSquare className="h-4 w-4 text-muted" aria-hidden="true" />
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {checklistQuery.isLoading ? <LoadingState label="Loading checklist…" /> : null}
        {checklistQuery.isError ? (
          <ErrorState
            title="Checklist unavailable"
            description="Could not load checklist items."
            onRetry={() => void checklistQuery.refetch()}
          />
        ) : null}

        {checklistQuery.data && checklistQuery.data.items.length === 0 ? (
          <EmptyState
            title="No checklist items"
            description="Add small steps to make this task easier to complete."
          />
        ) : null}

        {checklistQuery.data?.items.length ? (
          <ul className="space-y-2">
            {checklistQuery.data.items.map((item) => (
              <li
                key={item.id}
                className="border-border flex items-center gap-3 rounded-md border bg-surface px-3 py-2"
              >
                <input
                  type="checkbox"
                  checked={item.isCompleted}
                  disabled={!canEdit || toggleMutation.isPending}
                  onChange={(e) =>
                    toggleMutation.mutate({ itemId: item.id, isCompleted: e.target.checked })
                  }
                  aria-label={`Mark ${item.text} ${item.isCompleted ? 'incomplete' : 'complete'}`}
                  className="border-border h-4 w-4 rounded"
                />
                <span
                  className={`flex-1 text-sm ${item.isCompleted ? 'text-muted line-through' : 'text-ink'}`}
                >
                  {item.text}
                </span>
                {canEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete ${item.text}`}
                    onClick={() => deleteMutation.mutate(item.id)}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {canEdit ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const value = text.trim();
              if (!value) return;
              addMutation.mutate(value);
            }}
          >
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Add checklist item"
              maxLength={500}
              aria-label="New checklist item"
            />
            <Button type="submit" disabled={addMutation.isPending || !text.trim()}>
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              Add
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
