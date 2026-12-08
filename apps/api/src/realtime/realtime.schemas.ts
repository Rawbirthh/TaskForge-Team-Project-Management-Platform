import { z } from 'zod';

export const socketAuthSchema = z.object({
  token: z.string().min(1).max(4096),
});

export const realtimeWorkspaceRoomSchema = z.object({
  v: z.literal(1),
  workspaceId: z.string().cuid(),
});

export const realtimeProjectRoomSchema = z.object({
  v: z.literal(1),
  workspaceId: z.string().cuid(),
  projectId: z.string().cuid(),
});

export type SocketAuthInput = z.infer<typeof socketAuthSchema>;
export type RealtimeWorkspaceRoomInput = z.infer<typeof realtimeWorkspaceRoomSchema>;
export type RealtimeProjectRoomInput = z.infer<typeof realtimeProjectRoomSchema>;
