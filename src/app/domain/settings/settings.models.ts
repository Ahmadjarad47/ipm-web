import { Entity } from '@core/models/entity.model';

/**
 * Organisation-wide policies the SRS leaves configurable (§9.2 open decisions).
 * One record; edited by holders of `settings.manage`; every change is audited.
 */
export interface SystemSettings extends Entity {
  /** FR-AUTH-06 */
  readonly sessionHours: number;
  /** FR-COL-02: how long an author may edit their comment. */
  readonly commentEditHours: number;
  /** FR-COL-05 */
  readonly attachmentMaxMb: number;
  readonly attachmentExtensions: readonly string[];
  /** FR-REL-07: links between projects (default off). */
  readonly allowCrossProjectRelations: boolean;
  /** FR-APR-06: explicit, audited exception to the self-approval ban. */
  readonly allowSelfApproval: boolean;
  /** NFR-10 */
  readonly timeZone: string;
  /** NFR-13 */
  readonly auditRetentionDays: number;
  /** §9.2 visibility: new projects private by default. */
  readonly projectsPrivateByDefault: boolean;
  /** §4.4: work item types counted in project progress; empty = all types. */
  readonly progressIncludedTypeIds: readonly string[];
  /** How a work item's «نسبة الإنجاز» is set: typed by hand, or taken from its status's percent. */
  readonly progressMode: ProgressMode;
  /** R13: ISO weekdays (1 Monday … 7 Sunday) that count as working days; at least one, no repeats. */
  readonly workingDays: readonly IsoWeekday[];
}

export type ProgressMode = 'manual' | 'status';

export const PROGRESS_MODE_LABELS: Readonly<Record<ProgressMode, string>> = {
  manual: 'يدويًا لكل عمل',
  status: 'حسب حالة العمل',
};

export type SettingsUpdate = Partial<Omit<SystemSettings, keyof Entity>> & { readonly version: number };

export const DEFAULT_SETTINGS: Omit<SystemSettings, keyof Entity> = {
  sessionHours: 8,
  commentEditHours: 24,
  attachmentMaxMb: 10,
  attachmentExtensions: ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'txt', 'csv', 'docx', 'xlsx', 'pptx', 'zip'],
  allowCrossProjectRelations: false,
  allowSelfApproval: false,
  timeZone: 'Asia/Riyadh',
  auditRetentionDays: 2555,
  projectsPrivateByDefault: true,
  progressIncludedTypeIds: [],
  progressMode: 'manual',
  workingDays: [1, 2, 3, 4, 7],
};

/** ISO 8601 weekday: 1 Monday … 7 Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** The week as the settings screen lists it, starting on Saturday as the organisation's calendar does. */
export const WEEKDAYS: readonly { readonly day: IsoWeekday; readonly label: string }[] = [
  { day: 6, label: 'السبت' },
  { day: 7, label: 'الأحد' },
  { day: 1, label: 'الإثنين' },
  { day: 2, label: 'الثلاثاء' },
  { day: 3, label: 'الأربعاء' },
  { day: 4, label: 'الخميس' },
  { day: 5, label: 'الجمعة' },
];

/** R13 on the client: at least one day, each 1–7, no repeats. `null` when the list is fine. */
export function workingDaysProblem(days: readonly number[]): string | null {
  if (!days.length) return 'اختر يوم عمل واحدًا على الأقل';
  if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return 'أيام العمل من 1 (الإثنين) إلى 7 (الأحد)';
  if (new Set(days).size !== days.length) return 'يوم مكرر في أيام العمل';
  return null;
}

/** The days in ISO order, so the saved list does not depend on the order they were ticked in. */
export function sortWeekdays(days: readonly IsoWeekday[]): readonly IsoWeekday[] {
  return [...new Set(days)].sort((a, b) => a - b);
}
