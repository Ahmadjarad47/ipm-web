import { addDays } from '@shared/util/org-date';
import type { MyTasks, MyTasksQuery } from './my-tasks.api';
import { MyTaskItem, TaskBucket, WorkItem } from './work-item.models';

interface ProjectName {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

interface StatusCategoryOf {
  readonly id: string;
  readonly category: string;
}

/** The due-date section of an open task; the week runs from Sunday to Saturday. `today` is the organisation's date. */
export function bucketOf(dueDate: string | null | undefined, today: string): TaskBucket {
  const due = dueDate?.slice(0, 10);
  if (!due) return 'none';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  return due <= addDays(today, 6 - weekday) ? 'week' : 'later';
}

/**
 * The answer of `GET /me/tasks`, built from the caller's work items for a server that lacks that route: open tasks by due date
 * (undated last), done tasks newest first. Cancelled items are in neither list. The counts ignore the filters and the page.
 */
export function composeMyTasks(
  query: MyTasksQuery,
  items: readonly WorkItem[],
  projects: readonly ProjectName[],
  statuses: readonly StatusCategoryOf[],
  today: string,
): MyTasks {
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const categoryById = new Map(statuses.map((s) => [s.id, s.category]));
  const all: MyTaskItem[] = items.map((item) => {
    const statusCategory = categoryById.get(item.statusId) ?? '';
    const project = projectById.get(item.projectId);
    const open = statusCategory !== 'done' && statusCategory !== 'cancelled';
    return { ...item, statusCategory, projectCode: project?.code ?? '', projectName: project?.name ?? '', bucket: open ? bucketOf(item.dueDate, today) : null };
  });
  const open = all.filter((t) => t.bucket !== null);
  const done = all.filter((t) => t.statusCategory === 'done');
  const inBucket = (bucket: TaskBucket) => open.filter((t) => t.bucket === bucket).length;

  const q = query.q?.trim().toLowerCase();
  const matching = (query.state === 'done' ? done : open).filter(
    (t) =>
      (!query.projectId || t.projectId === query.projectId) &&
      (!query.priorities?.length || query.priorities.includes(t.priority)) &&
      (!q || t.ref.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)),
  );
  const finishedAt = (t: MyTaskItem) => t.completedAt ?? t.updatedAt ?? '';
  matching.sort((a, b) =>
    query.state === 'done' ? finishedAt(b).localeCompare(finishedAt(a)) : (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.ref.localeCompare(b.ref),
  );

  const openByProject = new Map<string, number>();
  for (const t of open) openByProject.set(t.projectId, (openByProject.get(t.projectId) ?? 0) + 1);
  const start = (query.page - 1) * query.pageSize;
  return {
    page: { items: matching.slice(start, start + query.pageSize), total: matching.length, page: query.page, pageSize: query.pageSize },
    summary: {
      open: open.length,
      overdue: inBucket('overdue'),
      dueToday: inBucket('today'),
      dueThisWeek: inBucket('week'),
      done: done.length,
      byProject: [...openByProject].map(([projectId, count]) => ({
        projectId,
        code: projectById.get(projectId)?.code ?? '',
        name: projectById.get(projectId)?.name ?? '',
        open: count,
      })),
    },
  };
}
