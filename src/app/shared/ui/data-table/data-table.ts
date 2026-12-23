import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort as MatSortEvent } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { Sort } from '@core/models/entity.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { EmptyState } from '../empty-state/empty-state';
import { ErrorState } from '../error-state/error-state';
import { Icon } from '../icon/icon';
import { Paginator } from '../paginator/paginator';
import { CellContext, ColumnDef, loadTablePrefs, saveTablePrefs, TableDensity, TablePrefs } from './data-table.models';

let nextTableId = 0;

/**
 * Generic, typed data table: columns, sorting, paging, loading and empty states.
 *
 *   <app-data-table tableId="work-items" [rows]="store.items()" [columns]="columns" [total]="store.total()"
 *     [page]="store.query().page" [pageSize]="store.query().pageSize" [sort]="store.query().sort"
 *     (sortChange)="store.setSort($event)" (pageChange)="store.setPage($event)"
 *     (pageSizeChange)="store.setPageSize($event)" (rowClick)="open($event)">
 *     <button toolbar mat-stroked-button>extra tool</button>
 *   </app-data-table>
 *
 * `error` (true or a message) replaces the rows with an error panel and `(retry)`; `filtered` picks the
 * "adjust the filters" empty text. Clicks on links, buttons and form controls inside a row (or on anything
 * marked `data-no-row`) never trigger `rowClick`.
 *
 * It is stateless about data: the parent (usually an `EntityListStore`) owns paging and sort.
 * With `tableId` it also remembers the visible columns, density and page size per browser
 * (read the saved page size with `loadTablePrefs(id).pageSize`).
 */
@Component({
  selector: 'app-data-table',
  imports: [
    NgTemplateOutlet,
    Paginator,
    EmptyState,
    ErrorState,
    Icon,
    MatTableModule,
    MatSortModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatMenuModule,
    MatCheckbox,
    MatFormFieldModule,
    MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './data-table.html',
  styleUrl: './data-table.scss',
})
export class DataTable<T extends { id: string }> {
  protected readonly uid = ++nextTableId;
  private readonly defaults = inject(PreferencesStore, { optional: true });

  readonly rows = input.required<readonly T[]>();
  readonly columns = input.required<readonly ColumnDef<T>[]>();
  readonly loading = input(false);
  readonly total = input<number | null>(null);
  readonly page = input(1);
  readonly pageSize = input(10);
  readonly sort = input<Sort<T> | undefined>(undefined);
  readonly clickable = input(true);
  readonly emptyTitle = input('لا توجد بيانات');
  /** Overrides the default empty text, which depends on `filtered`. */
  readonly emptyText = input<string | null>(null);
  /** True while filters or a search are active: the empty text then suggests adjusting them. */
  readonly filtered = input(false);
  /** Load failure: `true` shows the default message, a string shows that message. Replaces rows and empty state. */
  readonly error = input<boolean | string | null>(null);
  readonly caption = input<string>('');
  /** Enables persistent column / density / page-size preferences. Unique per table. */
  readonly tableId = input<string | null>(null);

  readonly sortChange = output<Sort<T> | undefined>();
  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();
  readonly rowClick = output<T>();
  readonly retry = output<void>();

  protected readonly prefs = linkedSignal<TablePrefs>(() =>
    loadTablePrefs(this.tableId(), this.defaults?.prefs().tableDensity ?? 'comfortable'),
  );
  /** Loading with nothing to show yet: placeholder rows render as shimmering bars. */
  protected readonly skeleton = computed(() => this.loading() && !this.rows().length);

  /** Rows of the previous query still on screen while the next one loads: shown, but not usable. */
  protected readonly stale = computed(() => this.loading() && !!this.rows().length);

  protected readonly visibleColumns = computed(() => this.columns().filter((c) => this.isVisible(c)));
  protected readonly chooserColumns = computed(() => this.columns().filter((c) => !c.required));
  protected readonly displayedColumns = computed(() => this.visibleColumns().map((c) => c.key));
  /** Rows handed to `mat-table`; while the first load runs, a few id-only stubs stand in for rows. */
  protected readonly tableRows = computed<readonly T[]>(() =>
    this.skeleton() ? Array.from({ length: Math.min(this.pageSize(), 6) }, (_, i) => ({ id: `skeleton-${i}` }) as T) : this.rows(),
  );
  protected readonly showPaginator = computed(() => (this.total() ?? 0) > Math.min(this.pageSize(), 10));
  protected readonly emptyMessage = computed(
    () => this.emptyText() ?? (this.filtered() ? 'جرّب تعديل الفلاتر أو البحث.' : 'لا توجد بيانات بعد'),
  );
  protected readonly errorMessage = computed(() => {
    const e = this.error();
    return typeof e === 'string' && e ? e : 'حدث خطأ أثناء الاتصال بالخادم. حاول مرة أخرى.';
  });
  protected readonly sortableColumns = computed(() => this.visibleColumns().filter((c) => c.sortable));
  /** Sort field that names no visible sortable column (e.g. a hidden one), kept so the select shows the truth. */
  protected readonly unlistedSort = computed(() => {
    const field = this.sort()?.field;
    return field && !this.sortableColumns().some((c) => c.key === field) ? field : null;
  });
  /** Rows before the current page, so `aria-rowindex` stays absolute across pages. */
  protected readonly rowOffset = computed(() => Math.max(0, this.page() - 1) * this.pageSize());
  protected readonly rowCount = computed(() => (this.total() ?? this.rows().length) + 1);

  protected isVisible(col: ColumnDef<T>): boolean {
    if (col.required) return true;
    return this.prefs().columns[col.key] ?? !col.hidden;
  }

  protected toggleColumn(col: ColumnDef<T>): void {
    this.update({ columns: { ...this.prefs().columns, [col.key]: !this.isVisible(col) } });
  }

  protected resetColumns(): void {
    this.update({ columns: {} });
  }

  protected setDensity(density: TableDensity): void {
    this.update({ density });
  }

  protected changePageSize(size: number): void {
    this.update({ pageSize: size });
    this.pageSizeChange.emit(size);
  }

  private update(patch: Partial<TablePrefs>): void {
    const next = { ...this.prefs(), ...patch };
    this.prefs.set(next);
    saveTablePrefs(this.tableId(), next);
  }

  protected value(row: T, col: ColumnDef<T>): unknown {
    return col.key.startsWith('_') ? null : row[col.key as keyof T];
  }

  protected text(row: T, col: ColumnDef<T>): string {
    if (col.format) return col.format(row);
    const v = this.value(row, col);
    return v === null || v === undefined || v === '' ? '—' : String(v);
  }

  protected context(row: T, col: ColumnDef<T>, index: number): CellContext<T> {
    return { $implicit: row, value: this.value(row, col), index };
  }

  protected label(col: ColumnDef<T>): string | null {
    return col.mobileLabel ?? (col.header || null);
  }

  /** Header click (`matSort`): cycles asc → desc → none, the parent owns the sort. */
  protected onSortChange(event: MatSortEvent): void {
    if (!event.direction) this.sortChange.emit(undefined);
    else this.sortChange.emit({ field: event.active as keyof T & string, direction: event.direction });
  }

  /** Mobile "sort by" select: keeps the current direction (asc by default); empty = unsorted. */
  protected onSortField(value: string): void {
    const field = value as keyof T & string;
    this.sortChange.emit(field ? { field, direction: this.sort()?.direction ?? 'asc' } : undefined);
  }

  protected flipDirection(): void {
    const current = this.sort();
    if (current) this.sortChange.emit({ field: current.field, direction: current.direction === 'asc' ? 'desc' : 'asc' });
  }

  protected sortLabel(col: ColumnDef<T>): string {
    return col.header || col.srHeader || col.mobileLabel || col.key;
  }

  protected onRowClick(event: Event, row: T): void {
    if (!this.clickable() || this.skeleton()) return;
    const target = event.target as Element | null;
    const hit = target?.closest('a,button,input,select,textarea,label,[data-no-row]');
    // Ignore interactive content inside the row (but not ancestors outside the row itself).
    if (hit && hit !== event.currentTarget && (event.currentTarget as Element).contains(hit)) return;
    this.rowClick.emit(row);
  }

  protected onRowKey(event: KeyboardEvent, row: T): void {
    // Only when the row itself is focused, not a button/link inside a cell.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.rowClick.emit(row);
    }
  }

  protected trackRow = (_: number, row: T): string => row.id;
}
