import { taskDueReminderDispatchPayloadSchema } from '../../schemas/job.schemas.js';
import { dispatchDueTaskReminders } from '../../services/task-reminder.service.js';

export async function handleDueDateReminderDispatch(
  payload: unknown,
): Promise<{ processed: number }> {
  const parsed = taskDueReminderDispatchPayloadSchema.parse(payload);
  const processed = await dispatchDueTaskReminders(parsed.limit);
  return { processed };
}
