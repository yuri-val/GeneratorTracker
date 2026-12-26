// Service history (since 3.4): marking a task serviced writes a ServiceRecord, and the task's
// "last service" follows its newest record. Every write goes through storage, so records are
// pending with a fresh lastModified and sync like any other entity.
import type { MaintenanceTask, ServiceRecord } from '../models/types';
import {
  deleteServiceRecord,
  getMaintenanceTasks,
  getServiceRecords,
  saveMaintenanceTask,
  saveServiceRecord,
} from '../utils/storage';
import { generateId, getCurrentDate, latestServiceOfTask, markTaskServiced } from '../utils/calculations';

/** Point the task's "last service" at a record (no write when it already matches). */
const alignTask = async (task: MaintenanceTask, record: ServiceRecord): Promise<void> => {
  if (task.lastServiceDate === record.date && task.lastServiceHours === record.engineHours) return;
  await saveMaintenanceTask(markTaskServiced(task, record.engineHours, record.date));
};

/**
 * "Done" on a task: reset its interval from now and keep the service in the history.
 * Returns the new record (the snackbar offers to add cost and notes to it).
 */
export async function markServiced(task: MaintenanceTask, engineHours: number, date = getCurrentDate()): Promise<ServiceRecord> {
  const now = new Date().toISOString();
  const record: ServiceRecord = {
    id: generateId(),
    generatorId: task.generatorId,
    taskId: task.id,
    title: task.title,
    date,
    engineHours,
    createdAt: now,
    lastModified: now,
    syncStatus: 'pending',
  };
  await saveServiceRecord(record);
  await saveMaintenanceTask(markTaskServiced(task, engineHours, date));
  return record;
}

/**
 * Save a new or edited record. When it is the newest service of its task, the task's interval
 * counts from it (so fixing the date or hours of the last service fixes the task too).
 */
export async function recordService(record: ServiceRecord): Promise<void> {
  await saveServiceRecord(record);
  if (!record.taskId) return;
  const [tasks, records] = await Promise.all([getMaintenanceTasks(record.generatorId), getServiceRecords(record.generatorId)]);
  const task = tasks.find(t => t.id === record.taskId);
  if (task && latestServiceOfTask(records, task.id)?.id === record.id) await alignTask(task, record);
}

/**
 * Delete a record. Deleting the newest service of a task takes the task back to the one before
 * (an "undo" of marking it serviced); with no earlier record the task is left as it is.
 */
export async function removeService(record: ServiceRecord): Promise<void> {
  const before = record.taskId ? await getServiceRecords(record.generatorId) : [];
  const wasLatest = !!record.taskId && latestServiceOfTask(before, record.taskId)?.id === record.id;
  await deleteServiceRecord(record.id);
  if (!wasLatest || !record.taskId) return;
  const previous = latestServiceOfTask(before.filter(r => r.id !== record.id), record.taskId);
  if (!previous) return;
  const task = (await getMaintenanceTasks(record.generatorId)).find(t => t.id === record.taskId);
  if (task) await alignTask(task, previous);
}
