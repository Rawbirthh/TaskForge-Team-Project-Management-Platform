import { taskRecurrenceDispatchPayloadSchema } from '../../schemas/job.schemas.js';
import { dispatchDueTaskRecurrences } from '../../services/task-recurrence.service.js';

export async function handleTaskRecurrenceDispatch(
  payload: unknown,
): Promise<{ processed: number }> {
  const parsed = taskRecurrenceDispatchPayloadSchema.parse(payload);
  const processed = await dispatchDueTaskRecurrences(parsed.limit);
  return { processed };
}
