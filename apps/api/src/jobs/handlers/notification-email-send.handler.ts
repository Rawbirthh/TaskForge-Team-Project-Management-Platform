import { notificationEmailSendPayloadSchema } from '../../schemas/job.schemas.js';
import { mailer } from '../../lib/mailer.js';
import { prisma } from '../../lib/prisma.js';
import { getNotificationPreferences } from '../../services/notification-preferences.service.js';

export async function handleNotificationEmailSend(payload: unknown): Promise<void> {
  const parsed = notificationEmailSendPayloadSchema.parse(payload);

  const user = await prisma.user.findUnique({
    where: { id: parsed.recipientUserId },
    select: {
      id: true,
      email: true,
      emailVerifiedAt: true,
      deactivatedAt: true,
      deletionRequestedAt: true,
    },
  });
  if (!user || user.deactivatedAt || user.deletionRequestedAt || !user.emailVerifiedAt) return;
  if (user.email !== parsed.recipientEmail) {
    // stale payload; send to current verified email? no - keep simple and safe
  }

  const prefs = await getNotificationPreferences(user.id, prisma);
  const enabled =
    parsed.notificationType === 'TASK_ASSIGNED'
      ? prefs.emailTaskAssigned
      : parsed.notificationType === 'TASK_MENTION'
        ? prefs.emailTaskMention
        : prefs.emailDueDateReminders;
  if (!enabled) return;

  const to = user.email;
  if (parsed.notificationType === 'TASK_ASSIGNED') {
    await mailer.sendTaskAssignedEmail(to, parsed.templateData);
  } else if (parsed.notificationType === 'TASK_MENTION') {
    await mailer.sendTaskMentionEmail(to, parsed.templateData);
  } else {
    await mailer.sendTaskDueReminderEmail(to, parsed.templateData);
  }
}
