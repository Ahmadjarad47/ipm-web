import { Injectable } from '@angular/core';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { formatNumber } from '../../util/format';

/** Arabic labels for `mat-paginator` (Latin digits, as everywhere else in the app). */
@Injectable()
export class ArabicPaginatorIntl extends MatPaginatorIntl {
  override itemsPerPageLabel = 'عدد الصفوف';
  override nextPageLabel = 'الصفحة التالية';
  override previousPageLabel = 'الصفحة السابقة';
  override firstPageLabel = 'الصفحة الأولى';
  override lastPageLabel = 'الصفحة الأخيرة';

  override getRangeLabel = (page: number, pageSize: number, length: number): string => {
    if (length === 0 || pageSize === 0) return `0 من ${formatNumber(length)}`;
    const total = Math.max(length, 0);
    const start = page * pageSize;
    const end = Math.min(start + pageSize, total);
    return `${formatNumber(start + 1)}–${formatNumber(end)} من ${formatNumber(total)}`;
  };
}
