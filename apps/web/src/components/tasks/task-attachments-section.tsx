import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import {
  confirmTaskAttachment,
  deleteTaskAttachment,
  getTaskAttachmentDownload,
  initTaskAttachmentUpload,
  listTaskAttachments,
  uploadFileToUrl,
} from '@/features/projects/task-attachment-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface Props {
  workspaceId: string;
  projectId: string;
  taskId: string;
  canWrite: boolean;
  taskArchived: boolean;
  projectArchived: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function TaskAttachmentsSection({
  workspaceId,
  projectId,
  taskId,
  canWrite,
  taskArchived,
  projectArchived,
}: Props) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const canMutate = canWrite && !taskArchived && !projectArchived;

  const queryKey = ['task-attachments', workspaceId, projectId, taskId, 1] as const;

  const attachmentsQuery = useQuery({
    queryKey,
    queryFn: () => listTaskAttachments(workspaceId, projectId, taskId, 1),
  });

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['task-attachments', workspaceId, projectId, taskId],
      }),
      queryClient.invalidateQueries({
        queryKey: ['task-activity', workspaceId, projectId, taskId],
      }),
    ]);

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const init = await initTaskAttachmentUpload(workspaceId, projectId, taskId, {
        fileName: file.name,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
      });
      await uploadFileToUrl(init.upload.url, file, init.upload.headers);
      await confirmTaskAttachment(workspaceId, projectId, taskId, init.attachment.id);
    },
    onSuccess: async () => {
      await invalidate();
      toast.success('Attachment uploaded.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to upload attachment.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: string) =>
      deleteTaskAttachment(workspaceId, projectId, taskId, attachmentId),
    onSuccess: async () => {
      await invalidate();
      toast.success('Attachment deleted.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to delete attachment.'));
    },
  });

  async function handleDownload(attachmentId: string) {
    try {
      setBusyId(attachmentId);
      const res = await getTaskAttachmentDownload(workspaceId, projectId, taskId, attachmentId);
      window.open(res.download.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast.error(getProjectErrorMessage(error, 'Failed to download attachment.'));
    } finally {
      setBusyId(null);
    }
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File is too large (max 10 MB).');
      e.target.value = '';
      return;
    }
    uploadMutation.mutate(file);
  }

  const items = attachmentsQuery.data?.items ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div>
          <CardTitle>Attachments</CardTitle>
          <p className="mt-1 text-sm text-muted">Private files attached to this task.</p>
        </div>
        {canMutate ? (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={onFileChange}
              aria-label="Upload attachment"
              data-testid="attachment-file-input"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadMutation.isPending}
            >
              {uploadMutation.isPending ? 'Uploading…' : 'Upload file'}
            </Button>
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {attachmentsQuery.isLoading ? (
          <div className="space-y-2" aria-live="polite">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : attachmentsQuery.isError ? (
          <div className="space-y-2">
            <p className="text-sm text-danger">Failed to load attachments.</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void attachmentsQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted">No attachments yet.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto pr-1">
            <ul className="space-y-2">
              {items.map((a) => (
                <li
                  key={a.id}
                  className="border-border flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{a.fileName}</p>
                    <p className="text-xs text-muted">
                      {formatBytes(a.sizeBytes)} · {a.uploadedBy.displayName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDownload(a.id)}
                      disabled={busyId === a.id}
                    >
                      Download
                    </Button>
                    {canMutate ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (window.confirm('Delete this attachment?'))
                            deleteMutation.mutate(a.id);
                        }}
                        disabled={deleteMutation.isPending}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
