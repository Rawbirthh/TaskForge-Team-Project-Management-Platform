import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';

export interface NotificationPreferencesDto {
  emailTaskAssigned: boolean;
  emailTaskMention: boolean;
  emailDueDateReminders: boolean;
  inAppDueDateReminders: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesDto = {
  emailTaskAssigned: true,
  emailTaskMention: true,
  emailDueDateReminders: true,
  inAppDueDateReminders: true,
};

type DbClient = Prisma.TransactionClient | typeof prisma;

function toDto(row: {
  emailTaskAssigned: boolean;
  emailTaskMention: boolean;
  emailDueDateReminders: boolean;
  inAppDueDateReminders: boolean;
}): NotificationPreferencesDto {
  return {
    emailTaskAssigned: row.emailTaskAssigned,
    emailTaskMention: row.emailTaskMention,
    emailDueDateReminders: row.emailDueDateReminders,
    inAppDueDateReminders: row.inAppDueDateReminders,
  };
}

export async function getNotificationPreferences(
  userId: string,
  db: DbClient = prisma,
): Promise<NotificationPreferencesDto> {
  const row = await db.userNotificationPreference.findUnique({ where: { userId } });
  return row ? toDto(row) : { ...DEFAULT_NOTIFICATION_PREFERENCES };
}

export async function updateNotificationPreferences(
  userId: string,
  input: Partial<{
    [K in keyof NotificationPreferencesDto]: NotificationPreferencesDto[K] | undefined;
  }>,
  db: DbClient = prisma,
): Promise<NotificationPreferencesDto> {
  const existing = await db.userNotificationPreference.findUnique({ where: { userId } });
  const data = {
    emailTaskAssigned: input.emailTaskAssigned ?? existing?.emailTaskAssigned ?? true,
    emailTaskMention: input.emailTaskMention ?? existing?.emailTaskMention ?? true,
    emailDueDateReminders: input.emailDueDateReminders ?? existing?.emailDueDateReminders ?? true,
    inAppDueDateReminders: input.inAppDueDateReminders ?? existing?.inAppDueDateReminders ?? true,
  };

  const row = await db.userNotificationPreference.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return toDto(row);
}
