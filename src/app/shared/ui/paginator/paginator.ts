import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { PAGE_SIZE_OPTIONS } from '../data-table/data-table.models';

/**
 * Page controls over Material's `mat-paginator`. `page` is 1-based (the API/store convention);
 * labels come from `ArabicPaginatorIntl`.
 */
@Component({
  selector: 'app-paginator',
  imports: [MatPaginator],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-paginator
      aria-label="ترقيم الصفحات"
      [length]="total()"
      [pageSize]="pageSize()"
      [pageIndex]="page() - 1"
      [pageSizeOptions]="pageSizeOptions()"
      [showFirstLastButtons]="true"
      (page)="onPage($event)"
    />
  `,
  styles: `
    :host { display: block; border-top: 1px solid var(--c-border); }
    mat-paginator { background: transparent; }
  `,
})
export class Paginator {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly total = input.required<number>();
  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();
  readonly pageSizeOptions = input<readonly number[]>(PAGE_SIZE_OPTIONS);

  protected onPage(event: PageEvent): void {
    if (event.pageSize !== this.pageSize()) {
      this.pageSizeChange.emit(event.pageSize);
      return;
    }
    const page = event.pageIndex + 1;
    if (page !== this.page()) this.pageChange.emit(page);
  }
}
