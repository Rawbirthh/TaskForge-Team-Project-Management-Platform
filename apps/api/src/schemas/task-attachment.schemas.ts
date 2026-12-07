import { z } from 'zod';

const fileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'File name contains invalid characters') // eslint-disable-line no-control-regex -- intentionally rejects control chars
  .refine((v) => !/[\\/]/.test(v), 'File name must not contain path separators');

export const attachmentContentTypeSchema = z.enum([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const EXT_BY_TYPE: Record<string, string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'text/markdown': ['.md', '.markdown'],
  'text/csv': ['.csv'],
  'application/zip': ['.zip'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
};

export function isAllowedFileNameForContentType(fileName: string, contentType: string): boolean {
  const lower = fileName.toLowerCase();
  const allowed = EXT_BY_TYPE[contentType];
  if (!allowed) return false;
  return allowed.some((ext) => lower.endsWith(ext));
}

export const taskAttachmentParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  taskId: z.string().min(1).max(64),
  attachmentId: z.string().min(1).max(64),
});

export const taskAttachmentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const initAttachmentUploadSchema = z
  .object({
    fileName: fileNameSchema,
    contentType: attachmentContentTypeSchema,
    sizeBytes: z.coerce.number().int().min(1),
    checksumSha256: z
      .string()
      .trim()
      .max(128)
      .regex(/^[A-Za-z0-9+/=_-]+$/, 'Invalid checksum format')
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (!isAllowedFileNameForContentType(value.fileName, value.contentType)) {
      ctx.addIssue({
        code: 'custom',
        path: ['fileName'],
        message: 'File extension does not match content type',
      });
    }
  });

export const attachmentTokenQuerySchema = z.object({
  token: z.string().min(1).max(2048),
});

export type InitAttachmentUploadInput = z.infer<typeof initAttachmentUploadSchema>;
export type TaskAttachmentListQueryInput = z.infer<typeof taskAttachmentListQuerySchema>;
