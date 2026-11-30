import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { EMPTY, expand, Observable, reduce } from 'rxjs';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentsApi } from '@domain/departments/department.api';
import { DepartmentMember } from '@domain/departments/department.models';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';

export interface FilterOption {
  readonly id: string;
  readonly label: string;
}

/** The largest page the API serves. */
const PAGE_SIZE = 200;

const byLabel = (a: FilterOption, b: FilterOption): number => a.label.localeCompare(b.label, 'ar');

/**
 * The names behind a department's dashboard and archive, all read from data the caller may see: the department's members
 * (past ones included), the projects visible to the caller and the projects named in the department's own answers.
 * Provided by the detail page.
 */
@Injectable()
export class DepartmentOptions {
  private readonly api = inject(DepartmentsApi);
  private readonly projects = inject(ProjectLookup);
  private readonly users = inject(UserLookup);

  /** Set by the page once the caller is known to have access; nothing is requested before that. */
  readonly departmentId = signal<string | null>(null);

  private readonly members = rxResource<readonly DepartmentMember[], string | undefined>({
    params: () => this.departmentId() ?? undefined,
    stream: ({ params }) => this.allMembers(params!),
    defaultValue: [],
  });

  /**
   * Project names collected from the statistics and archive answers: `departments.tasks.view` shows work of projects the
   * lookup cannot name. Kept while the filters narrow the answers, dropped with the department.
   */
  private readonly seenProjects = linkedSignal<string | null, ReadonlyMap<string, string>>({
    source: this.departmentId,
    computation: () => new Map<string, string>(),
  });

  readonly employees = computed<readonly FilterOption[]>(() => {
    const people = new Map<string, { name: string; current: boolean }>();
    for (const m of this.members.value()) {
      const current = m.to === null || !!people.get(m.userId)?.current;
      people.set(m.userId, { name: m.name, current });
    }
    return [...people]
      .map(([id, p]) => ({ id, label: p.current ? p.name : `${p.name} (سابق)` }))
      .sort(byLabel);
  });
  readonly employeesLoading = this.members.isLoading;
  readonly employeesError = computed(() => !!this.members.error());

  readonly projectOptions = computed<readonly FilterOption[]>(() => {
    const options = new Map<string, string>(this.seenProjects());
    for (const p of this.projects.items()) {
      options.set(p.id, p.archived ? `${p.name} (مؤرشف)` : p.name);
    }
    return [...options].map(([id, label]) => ({ id, label })).sort(byLabel);
  });
  readonly projectsLoading = computed(
    () => this.projects.loading() && !this.projects.items().length,
  );
  readonly projectsError = computed(() => !!this.projects.error());

  learnProjects(
    named: readonly { readonly projectId: string; readonly projectName: string }[],
  ): void {
    const known = this.seenProjects();
    const added = named.filter((p) => known.get(p.projectId) !== p.projectName);
    if (!added.length) return;
    this.seenProjects.set(
      new Map([...known, ...added.map((p) => [p.projectId, p.projectName] as const)]),
    );
  }

  employeeName(id: string): string {
    return this.members.value().find((m) => m.userId === id)?.name ?? this.users.nameOf(id);
  }

  reloadEmployees(): void {
    this.members.reload();
  }

  reloadProjects(): void {
    this.projects.reload();
  }

  private allMembers(id: string): Observable<readonly DepartmentMember[]> {
    const page = (n: number) =>
      this.api.members(id, { page: n, pageSize: PAGE_SIZE, includeFormer: true });
    return page(1).pipe(
      expand((res, index) =>
        res.items.length && (index + 1) * PAGE_SIZE < res.total ? page(index + 2) : EMPTY,
      ),
      reduce((all, res) => [...all, ...res.items], [] as readonly DepartmentMember[]),
    );
  }
}
