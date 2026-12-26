// What local notifications should be pending right now (since 3.4). Pure: the reminders service
// cancels everything and schedules this list again after every data change, so a reminder can
// never outlive the state that caused it (a stopped session, a refill, a serviced task).
import type { FleetItem } from '../hooks/useFleet';
import type { ReminderSettings } from './storage';
import { calculateMaintenanceStatus, parseLocalDate } from './calculations';
import { sessionElapsedMs } from '../services/sessions';

export type ReminderKind = 'longRun' | 'lowFuel' | 'maintenance';

export interface PlannedReminder {
  kind: ReminderKind;
  /** When to deliver, epoch ms (always in the future). */
  at: number;
  generatorId: string;
  generatorName: string;
  /** maintenance: the task title. */
  taskTitle?: string;
  /** longRun: the configured hours. */
  hours?: number;
}

const HOUR = 3_600_000;
/** Warn this long before the estimated fuel runs out. */
export const LOW_FUEL_LEAD_MS = 30 * 60_000;
/** Date-based service reminders arrive at this local hour of the due day. */
export const DUE_DATE_HOUR = 9;
/** iOS keeps at most 64 pending local notifications per app. */
export const MAX_REMINDERS = 60;
/** Nothing is scheduled closer than this (it would fire while the user is still looking at the screen). */
const MIN_LEAD_MS = 60_000;

/** `fleet` must be built for `now` (buildFleet(…, now)): fuel and engine hours include the running session. */
export function planReminders(fleet: FleetItem[], settings: ReminderSettings, now: number): PlannedReminder[] {
  const plan: PlannedReminder[] = [];
  const add = (reminder: PlannedReminder) => {
    if (Number.isFinite(reminder.at) && reminder.at - now >= MIN_LEAD_MS) plan.push(reminder);
  };

  for (const item of fleet) {
    const base = { generatorId: item.generator.id, generatorName: item.generator.name };
    const activeHours = item.running ? sessionElapsedMs(item.running, now) / HOUR : 0;

    if (item.running) {
      if (settings.longRunHours > 0) {
        const started = now - sessionElapsedMs(item.running, now);
        add({ ...base, kind: 'longRun', at: started + settings.longRunHours * HOUR, hours: settings.longRunHours });
      }
      if (settings.lowFuel && item.fuel?.known && item.fuel.lph > 0) {
        add({ ...base, kind: 'lowFuel', at: now + item.fuel.hoursLeft * HOUR - LOW_FUEL_LEAD_MS });
      }
    }

    if (!settings.maintenance) continue;
    for (const task of item.tasks) {
      const status = calculateMaintenanceStatus(task, item.engineHours + activeHours, new Date(now));
      const times: number[] = [];
      // By engine hours: only a running generator gets closer to the mark.
      if (item.running && status.hoursRemaining !== undefined && status.hoursRemaining > 0) {
        times.push(now + status.hoursRemaining * HOUR);
      }
      if (status.dueDate && status.daysRemaining !== undefined && status.daysRemaining > 0) {
        const due = parseLocalDate(status.dueDate);
        due.setHours(DUE_DATE_HOUR, 0, 0, 0);
        times.push(due.getTime());
      }
      // One reminder per task: whichever axis comes first.
      if (times.length > 0) add({ ...base, kind: 'maintenance', at: Math.min(...times), taskTitle: task.title });
    }
  }

  return plan.sort((a, b) => a.at - b.at).slice(0, MAX_REMINDERS);
}
