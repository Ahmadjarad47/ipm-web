/** A release / milestone of one project («الإصدار»). Locked and closed versions keep their work but accept no new work. */
export type VersionStatus = 'open' | 'locked' | 'closed';

export const VERSION_STATUSES: readonly VersionStatus[] = ['open', 'locked', 'closed'];

export const VERSION_STATUS_LABELS: Readonly<Record<VersionStatus, string>> = {
  open: 'مفتوح',
  locked: 'مقفل',
  closed: 'مغلق',
};

export interface ProjectVersion {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly description: string;
  readonly startDate: string | null;
  readonly dueDate: string | null;
  readonly status: VersionStatus;
  readonly workItemCount: number;
  readonly doneCount: number;
  /** 0–100, or `null` when no work is linked yet. */
  readonly percent: number | null;
  readonly version: number;
}

export interface VersionSave {
  readonly name: string;
  readonly description?: string;
  readonly startDate?: string | null;
  readonly dueDate?: string | null;
  readonly status?: VersionStatus;
}

/** Only open versions take new work; the one already linked stays selectable so an edit never drops it. */
export function assignableVersions(versions: readonly ProjectVersion[], currentId: string | null = null): readonly ProjectVersion[] {
  return versions.filter((v) => v.status === 'open' || v.id === currentId);
}

/** Open first, then locked, then closed; inside a group by due date (no date last), then by name. */
export function sortVersions(versions: readonly ProjectVersion[]): readonly ProjectVersion[] {
  const rank: Readonly<Record<VersionStatus, number>> = { open: 0, locked: 1, closed: 2 };
  return [...versions].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') ||
      a.name.localeCompare(b.name, 'ar'),
  );
}
