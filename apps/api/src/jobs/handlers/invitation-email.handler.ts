import { invitationEmailSendPayloadSchema } from '../../schemas/job.schemas.js';
import { sendInvitationEmailForOutbox } from '../../services/invitation.service.js';

export async function handleInvitationEmailSend(payload: unknown): Promise<void> {
  const parsed = invitationEmailSendPayloadSchema.parse(payload);
  await sendInvitationEmailForOutbox({
    invitationId: parsed.invitationId,
    workspaceId: parsed.workspaceId,
    workspaceName: parsed.workspaceName,
    inviterDisplayName: parsed.inviterDisplayName,
  });
}
