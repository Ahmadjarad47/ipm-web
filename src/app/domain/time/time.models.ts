/** Kind of work a time entry was spent on («نوع النشاط»), managed by `settings.manage`. Deactivated, never deleted. */
export interface TimeActivity {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  /** At most one activity is the default; the server clears the previous one when another becomes default. */
  readonly isDefault: boolean;
  readonly version: number;
}

export interface TimeActivitySave {
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  readonly isDefault: boolean;
}

/** Hours someone spent on a work item on one day («تسجيل الوقت»). Deleting one is final (audited). */
export interface TimeEntry {
  readonly id: string;
  readonly workItemId: string;
  readonly projectId: string;
  /** Whose time it is. */
  readonly userId: string;
  readonly userName: string;
  /** `yyyy-MM-dd`, never after today in the organisation time zone. */
  readonly spentOn: string;
  readonly hours: number;
  readonly activityId: string | null;
  readonly activityName: string | null;
  readonly comment: string;
  /** Who wrote the entry (differs from `userId` when a manager logged it for someone else). */
  readonly loggedBy: string;
  readonly createdAt: string;
  readonly version: number;
}

/** Body of `POST /work-items/{id}/time-entries` and `PUT /time-entries/{id}`. `userId` only to log for someone else (`time.manage`). */
export interface TimeEntrySave {
  readonly spentOn: string;
  readonly hours: number;
  readonly activityId?: string | null;
  readonly comment?: string | null;
  readonly userId?: string | null;
}

/** Filters of `GET /time-entries`; empty values are left out of the query. */
export interface TimeEntryQuery {
  readonly projectId?: string | null;
  readonly userId?: string | null;
  readonly workItemId?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly page: number;
  readonly pageSize: number;
}

export interface TimeEntryPage {
  readonly items: readonly TimeEntry[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  /** Over every entry the filters match, not only this page. */
  readonly totalHours: number;
}

/** Largest number of hours one entry may hold (server rule R1: 0 < hours ≤ 999, two decimals). */
export const MAX_ENTRY_HOURS = 999;

/** The query string of `GET /time-entries`: only the filters that hold a value. */
export function timeEntryParams(query: TimeEntryQuery): Readonly<Record<string, string>> {
  const out: Record<string, string> = { page: String(query.page), pageSize: String(query.pageSize) };
  for (const key of ['projectId', 'userId', 'workItemId', 'from', 'to'] as const) {
    const value = query[key]?.trim();
    if (value) out[key] = value;
  }
  return out;
}

/** Client checks of an entry before it is sent (the server re-checks R1); messages keyed like the API's field names. */
export function timeEntryProblems(save: { readonly spentOn: string | null; readonly hours: number | null }, today: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!save.spentOn) out['spentOn'] = 'التاريخ مطلوب';
  else if (save.spentOn > today) out['spentOn'] = 'لا يُسجَّل وقت لتاريخ بعد اليوم';
  const hours = save.hours;
  if (hours === null) out['hours'] = 'عدد الساعات مطلوب';
  else if (Number.isNaN(hours)) out['hours'] = 'أدخل رقمًا';
  else if (hours <= 0) out['hours'] = 'الساعات أكبر من صفر';
  else if (hours > MAX_ENTRY_HOURS) out['hours'] = `الحد الأعلى ${MAX_ENTRY_HOURS} ساعة`;
  return out;
}

/** The activity a new entry starts with: the active default one, otherwise none. */
export function defaultActivityId(activities: readonly TimeActivity[]): string | null {
  return activities.find((a) => a.active && a.isDefault)?.id ?? null;
}

/** Active activities in their order; the one an entry already uses stays selectable even when it was deactivated since. */
export function selectableActivities(activities: readonly TimeActivity[], currentId: string | null = null): readonly TimeActivity[] {
  return activities
    .filter((a) => a.active || a.id === currentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ar'));
}

/** Sum of hours, rounded to two decimals (floating point would otherwise show 0.30000000000000004). */
export function sumHours(entries: readonly { readonly hours: number }[]): number {
  return Math.round(entries.reduce((total, e) => total + e.hours, 0) * 100) / 100;
}

/** R3: the owner edits and deletes their own entries with `time.log`; `time.manage` edits anyone's. */
export function canChangeEntry(entry: Pick<TimeEntry, 'userId'>, me: string | null | undefined, canLog: boolean, canManage: boolean): boolean {
  return canManage || (canLog && !!me && entry.userId === me);
}

/** Newest day first; inside a day the latest written first. */
export function sortEntries(entries: readonly TimeEntry[]): readonly TimeEntry[] {
  return [...entries].sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt));
}
