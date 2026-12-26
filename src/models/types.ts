// Base sync metadata for all synced entities
export interface SyncMetadata {
  lastModified: string; // ISO 8601 datetime for conflict resolution
  syncStatus: 'synced' | 'pending' | 'error';
  syncedAt?: string; // Last successful sync timestamp
  userId?: string; // Firebase UID of the owner
}

export interface Generator extends SyncMetadata {
  id: string;
  name: string;
  model?: string;
  purchaseDate: string; // ISO 8601 date
  tankCapacity?: number; // litres; the fuel estimate is hidden when missing (since 3.0)
  /**
   * Hours added to the sum of the recorded sessions to get the engine hours (since 3.4): the generator's
   * own hour meter minus what the app has tracked. Set by "hour meter now" in the generator form; may
   * be negative. Missing = 0.
   */
  hoursOffset?: number;
  createdAt: string; // ISO 8601 datetime
}

export interface WorkSession extends SyncMetadata {
  id: string;
  generatorId: string;
  date: string; // ISO 8601 date
  startTime: string; // ISO 8601 time (HH:mm)
  endTime?: string; // ISO 8601 time (HH:mm) - optional for active sessions
  hours: number; // Calculated duration in hours (0 for active sessions)
  notes?: string;
  createdAt: string; // ISO 8601 datetime
  isActive?: boolean; // True if session is currently running
}

export interface Refill extends SyncMetadata {
  id: string;
  generatorId: string;
  date: string; // ISO 8601 date
  amount: number; // Liters or gallons
  time?: string; // ISO 8601 local time (HH:mm); older records fall back to createdAt (since 3.0)
  isFull?: boolean; // filled to the brim — calibrates the fuel estimate (since 3.0)
  notes?: string;
  createdAt: string; // ISO 8601 datetime
}

export interface MaintenanceTask extends SyncMetadata {
  id: string;
  generatorId: string;
  title: string;
  intervalHours?: number; // engine-hours interval between services
  intervalDays?: number; // calendar-days interval between services
  lastServiceHours: number; // engine hours recorded at the last service
  lastServiceDate: string; // ISO 8601 date (YYYY-MM-DD) of the last service
  notes?: string;
  createdAt: string; // ISO 8601 datetime
}

/**
 * One performed service (since 3.4): written when a task is marked serviced, or added by hand.
 * Records outlive their task (`taskId` may point to a deleted task; `title` is a copy).
 */
export interface ServiceRecord extends SyncMetadata {
  id: string;
  generatorId: string;
  taskId?: string; // the maintenance task this service reset, if any
  title: string;
  date: string; // ISO 8601 date (YYYY-MM-DD)
  engineHours: number; // engine hours at the service
  cost?: number; // in the user's own currency (no currency is stored)
  notes?: string;
  createdAt: string; // ISO 8601 datetime
}

export type MaintenanceStatusLevel = 'ok' | 'soon' | 'due';

export interface MaintenanceStatus {
  level: MaintenanceStatusLevel;
  hoursRemaining?: number; // engine hours until due (negative = overdue)
  daysRemaining?: number; // whole days until due (negative = overdue)
  dueHours?: number; // absolute engine-hour mark when due
  dueDate?: string; // ISO 8601 date when due
}

export interface MaintenanceSummary {
  level: MaintenanceStatusLevel;
  dueCount: number;
  soonCount: number;
  total: number;
}

export interface GeneratorStats {
  totalHours: number;
  totalRefills: number;
  averageFuelPerHour: number;
  lastWorkSessionDate?: string;
  lastRefillDate?: string;
}

// Auth user type
export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

// ===== Sync =====

export type EntityType = 'generator' | 'workSession' | 'refill' | 'maintenance' | 'serviceRecord';
export type ChildEntityType = Exclude<EntityType, 'generator'>;

export type SyncEntity = Generator | WorkSession | Refill | MaintenanceTask | ServiceRecord;

/** Everything the app keeps offline, one array per entity type. */
export interface LocalData {
  generators: Generator[];
  workSessions: WorkSession[];
  refills: Refill[];
  maintenanceTasks: MaintenanceTask[];
  serviceRecords: ServiceRecord[];
}

/**
 * Local record of a deletion that still has to reach the cloud. Recorded for every
 * delete (signed in or not) so a deleted record can never be resurrected by a pull.
 * Deleting a generator records one tombstone; its children are removed with it.
 */
export interface Tombstone {
  key: string; // `${entityType}:${entityId}`
  entityType: EntityType;
  entityId: string;
  generatorId?: string; // parent generator, required for child entities
  deletedAt: string; // ISO 8601 datetime
}

/** Pre-2.4.2 persisted sync queue item; only read to migrate old installs. */
export interface LegacySyncQueueItem {
  id: string;
  entityType: EntityType;
  entityId: string;
  operation: 'create' | 'update' | 'delete';
  data: any;
  timestamp: string;
  retryCount: number;
}
