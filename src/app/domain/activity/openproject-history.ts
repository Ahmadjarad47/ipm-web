import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';

/** One field change of an imported OpenProject journal; `from` / `to` are display strings resolved at import time. */
export interface OpenProjectChange {
  readonly field: string;
  readonly from: string | null;
  readonly to: string | null;
}

/** One imported OpenProject version of a work item or project (read-only, R6). */
export interface OpenProjectHistoryEntry {
  readonly id: string;
  readonly version: number;
  readonly at: string;
  readonly actorId: string | null;
  readonly actorName: string;
  readonly changes: readonly OpenProjectChange[];
}

export type OpenProjectHistorySubject = 'work-item' | 'project';

/** Arabic labels of the OpenProject field keys; `cf:<label>` keys are custom fields and unknown keys show as they are. */
export const OPENPROJECT_FIELD_LABELS: Readonly<Record<string, string>> = {
  subject: 'العنوان',
  description: 'الوصف',
  status: 'الحالة',
  type: 'النوع',
  priority: 'الأولوية',
  assignee: 'المكلَّف',
  accountable: 'المسؤول',
  version: 'الإصدار',
  start_date: 'تاريخ البدء',
  due_date: 'تاريخ الاستحقاق',
  estimated_hours: 'الساعات المقدّرة',
  remaining_hours: 'الساعات المتبقية',
  done_ratio: 'نسبة الإنجاز',
  parent: 'العمل الأب',
  project: 'المشروع',
  attachment_added: 'أُضيف مرفق',
  attachment_removed: 'أُزيل مرفق',
  name: 'الاسم',
  identifier: 'المعرّف',
  public: 'عام',
  active: 'نشط',
  parent_project: 'المشروع الأب',
  status_code: 'حالة السير',
  status_explanation: 'شرح حالة السير',
};

/** Fields whose values are long texts: their change is shown collapsed. */
const LONG_FIELDS: ReadonlySet<string> = new Set(['description', 'status_explanation']);

/** Characters beyond which any value is collapsed. */
export const LONG_VALUE_CHARS = 160;

/** Display label of an OpenProject field key. */
export function openProjectFieldLabel(field: string): string {
  if (field.startsWith('cf:')) {
    const label = field.slice(3).trim();
    return label ? `${label} (حقل مخصص)` : 'حقل مخصص';
  }
  return OPENPROJECT_FIELD_LABELS[field] ?? field;
}

/** A change is shown collapsed when it is a long-text field or either side is long. */
export function isLongChange(change: OpenProjectChange): boolean {
  return LONG_FIELDS.has(change.field) || (change.from?.length ?? 0) > LONG_VALUE_CHARS || (change.to?.length ?? 0) > LONG_VALUE_CHARS;
}

/** One side of a change for display: nothing is a dash. */
export function openProjectValue(value: string | null): string {
  return value === null || value.trim() === '' ? '—' : value;
}

/** Newest first, whatever order the answer used; changes default to none. */
export function toOpenProjectHistory(list: readonly OpenProjectHistoryEntry[] | null): readonly OpenProjectHistoryEntry[] {
  return [...(list ?? [])]
    .map((e) => ({ ...e, actorName: e.actorName ?? '', changes: e.changes ?? [] }))
    .sort((a, b) => b.at.localeCompare(a.at) || b.version - a.version);
}

/** The imported OpenProject journals of a work item or project («السجل من OpenProject»). */
@Injectable({ providedIn: 'root' })
export class OpenProjectHistoryApi {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  /** Quiet on failure (`X-Silent-Error`): the section shows its own inline error instead of a toast. */
  forSubject(subject: OpenProjectHistorySubject, id: string): Observable<readonly OpenProjectHistoryEntry[]> {
    const path = subject === 'project' ? 'projects' : 'work-items';
    return this.http
      .get<readonly OpenProjectHistoryEntry[]>(`${this.base}/${path}/${encodeURIComponent(id)}/openproject-history`, { headers: { 'X-Silent-Error': '1' } })
      .pipe(map(toOpenProjectHistory));
  }
}
