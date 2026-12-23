import { ChangeDetectionStrategy, Component, computed, inject, signal, TemplateRef, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime, distinctUntilChanged, Subject } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { AuditApi } from '@domain/activity/activity.api';
import { AUDIT_ACTION_LABELS, AuditEvent, AuditVerification, SubjectType } from '@domain/activity/activity.models';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { DataTable } from '@shared/ui/data-table/data-table';
import { loadTablePrefs } from '@shared/ui/data-table/data-table.models';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { CellContext, ColumnDef } from '@shared/ui/data-table/data-table.models';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { FiltersPanel } from '@shared/ui/filters-panel/filters-panel';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { pluralAr } from '@shared/util/plural-ar';
import { AuditEventDialog } from './audit-event-dialog';
import { activeChips, AuditFilterKey, AuditUiFilters, EMPTY_AUDIT_FILTERS } from './audit-filters';
import { SUBJECT_TYPE_LABELS } from './audit-labels';
import { AuditListStore } from './audit-list.store';

type Cell = TemplateRef<CellContext<AuditEvent>>;

/** Read-only, append-only audit log with filters and (permitted) CSV export. */
@Component({
  selector: 'app-audit-page',
  imports: [PageHeader, DataTable, FiltersPanel, EmptyState, ErrorState, Badge, Icon, AppDatePipe, UserNamePipe, MatButtonModule, MatCheckbox, MatChipsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  providers: [AuditListStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-page.html',
  styleUrl: './audit-page.scss',
})
export class AuditPage {
  protected readonly store = inject(AuditListStore);
  protected readonly auth = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly users = inject(UserLookup);
  private readonly auditApi = inject(AuditApi);
  private readonly toast = inject(ToastService);
  protected readonly exporting = signal(false);
  protected readonly projects = inject(ProjectLookup);

  protected readonly userItems = this.users.items;
  protected readonly subjectTypes = Object.entries(SUBJECT_TYPE_LABELS) as [SubjectType, string][];
  protected readonly actions = Object.entries(AUDIT_ACTION_LABELS);

  private readonly search$ = new Subject<string>();

  /** Mirror of the filter bar, used for the chips and for controlled inputs. */
  protected readonly ui = signal<AuditUiFilters>(EMPTY_AUDIT_FILTERS);
  protected readonly fromDate = computed(() => isoToDate(this.ui().from));
  protected readonly toDate = computed(() => isoToDate(this.ui().to));
  protected readonly chips = computed(() =>
    activeChips(this.ui(), (key, value) => {
      switch (key) {
        case 'projectId': return this.projects.get(value)?.name ?? value;
        case 'actorId': return this.users.nameOf(value);
        case 'subjectType': return SUBJECT_TYPE_LABELS[value as SubjectType] ?? value;
        case 'action': return AUDIT_ACTION_LABELS[value] ?? value;
        default: return value;
      }
    }),
  );

  /** Filters that live behind the «فلاتر» panel. */
  private static readonly EXTRA_KEYS: readonly AuditFilterKey[] = ['actorId', 'subjectType', 'action', 'subjectId', 'correlationId', 'security', 'from', 'to'];
  protected readonly extraCount = computed(() => this.chips().filter((c) => AuditPage.EXTRA_KEYS.includes(c.key)).length);
  protected readonly exportCount = computed(() =>
    pluralAr(this.store.total(), { one: 'حدث واحد', two: 'حدثان', few: 'أحداث', many: 'حدثًا' }),
  );

  protected readonly verifying = signal(false);
  protected readonly verification = signal<AuditVerification | null>(null);
  protected readonly verifyFailed = signal(false);

  constructor() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed()).subscribe((s) => this.set('search', s));
    const size = loadTablePrefs('audit').pageSize;
    if (size) this.store.setPageSize(size);
  }

  /** Updates one filter in the UI mirror and the server-side query. */
  protected set<K extends AuditFilterKey>(key: K, value: AuditUiFilters[K]): void {
    this.ui.update((f) => ({ ...f, [key]: value }));
    switch (key) {
      case 'search': this.store.setSearch(String(value).trim()); break;
      case 'from':
      case 'to': this.store.setDateFilter(key, String(value)); break;
      case 'security': this.store.setFilter('security', value ? true : undefined); break;
      default: this.store.setFilter(key as 'projectId' | 'actorId' | 'subjectType' | 'action' | 'subjectId' | 'correlationId', String(value) || undefined);
    }
  }

  protected clearAll(): void {
    this.ui.set(EMPTY_AUDIT_FILTERS);
    this.store.resetFilters();
  }

  protected clearExtra(): void {
    for (const key of AuditPage.EXTRA_KEYS) if (this.ui()[key]) this.clearOne(key);
  }

  protected clearOne(key: AuditFilterKey): void {
    this.set(key, EMPTY_AUDIT_FILTERS[key]);
  }

  /** The server recomputes the hash chain; the banner shows the first broken event if any. */
  protected verify(): void {
    if (this.verifying()) return;
    this.verifying.set(true);
    this.verifyFailed.set(false);
    this.auditApi.verify().subscribe({
      next: (v) => {
        this.verification.set(v);
        this.verifying.set(false);
      },
      error: () => {
        this.verification.set(null);
        this.verifyFailed.set(true);
        this.verifying.set(false);
      },
    });
  }

  private readonly timeCell = viewChild.required<Cell>('timeCell');
  private readonly actorCell = viewChild.required<Cell>('actorCell');
  private readonly actionCell = viewChild.required<Cell>('actionCell');
  private readonly subjectCell = viewChild.required<Cell>('subjectCell');
  private readonly securityCell = viewChild.required<Cell>('securityCell');
  private readonly corrCell = viewChild.required<Cell>('corrCell');

  protected readonly columns = computed<readonly ColumnDef<AuditEvent>[]>(() => [
    { key: 'at', header: 'الوقت', sortable: true, template: this.timeCell() },
    { key: 'actorId', header: 'المستخدم', template: this.actorCell() },
    { key: 'action', header: 'الإجراء', template: this.actionCell() },
    { key: 'subjectLabel', header: 'الموضوع', template: this.subjectCell() },
    { key: 'source', header: 'المصدر', hideOnMobile: true },
    { key: 'security', header: 'أمني', hideOnMobile: true, template: this.securityCell() },
    { key: 'correlationId', header: 'معرّف الارتباط', hideOnMobile: true, template: this.corrCell() },
  ]);

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected onSearch(event: Event): void {
    this.search$.next(this.text(event));
  }

  protected toIso(date: Date | null): string {
    return dateToIso(date) ?? '';
  }

  protected open(row: AuditEvent): void {
    this.dialog.open<AuditEventDialog, AuditEvent>(AuditEventDialog, { data: row, width: DIALOG_WIDTH.lg });
  }

  protected actionLabel(action: string): string | undefined {
    return AUDIT_ACTION_LABELS[action];
  }

  protected typeLabel(type: SubjectType): string {
    return SUBJECT_TYPE_LABELS[type];
  }

  /** The server builds the CSV of every event matching the current filters and records the export in the audit log. */
  protected exportCsv(): void {
    if (this.exporting()) return;
    this.exporting.set(true);
    this.auditApi.exportCsv(this.store.query()).subscribe({
      next: (file) => {
        this.exporting.set(false);
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        this.toast.success('تم تصدير السجل');
      },
      error: () => this.exporting.set(false),
    });
  }
}
