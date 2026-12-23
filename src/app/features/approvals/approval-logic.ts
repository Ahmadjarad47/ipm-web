import { BulkDecideResult, Delegation, DelegationCreate } from '@domain/approvals/approval.models';
import { PRIORITY_LABELS, Priority } from '@domain/work-items/work-item.models';
import { PluralForms, pluralAr } from '@shared/util/plural-ar';

/** Pure helpers for the approvals centre (kept free of Angular so they are unit-testable). */

/** Counted phrase for approval requests after a verb or preposition ("موافقة على 3 طلبات"). */
export const APPROVAL_REQUEST_COUNT: PluralForms = { one: 'طلب واحد', two: 'طلبين', few: 'طلبات', many: 'طلبًا', zero: 'لا طلبات' };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function plural(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

function span(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < HOUR) return 'أقل من ساعة';
  if (abs < DAY) return plural(Math.floor(abs / HOUR), 'ساعة', 'ساعتان', 'ساعات', 'ساعة');
  return plural(Math.floor(abs / DAY), 'يوم', 'يومان', 'أيام', 'يومًا');
}

/** «منذ 3 أيام» for an ISO timestamp. */
export function ageText(iso: string, now: number = Date.now()): string {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return ms < HOUR ? 'منذ أقل من ساعة' : `منذ ${span(ms)}`;
}

export type SlaState = 'none' | 'ok' | 'soon' | 'overdue';

/** Where a pending request stands against its stage due date (`soon` = under 4 hours left). */
export function slaState(stageDueAt: string | null | undefined, pending: boolean, now: number = Date.now()): SlaState {
  if (!pending || !stageDueAt) return 'none';
  const left = Date.parse(stageDueAt) - now;
  if (!Number.isFinite(left)) return 'none';
  return left < 0 ? 'overdue' : left < 4 * HOUR ? 'soon' : 'ok';
}

export function slaText(stageDueAt: string | null | undefined, pending: boolean, now: number = Date.now()): string {
  const state = slaState(stageDueAt, pending, now);
  if (state === 'none') return '';
  const diff = Date.parse(stageDueAt as string) - now;
  return state === 'overdue' ? `تأخّر ${span(diff)}` : `المهلة المتبقية: ${span(diff)}`;
}

export interface BulkSummary {
  readonly total: number;
  readonly okIds: readonly string[];
  readonly failed: readonly { readonly id: string; readonly message: string }[];
}

/** Splits a bulk-decide response into succeeded ids and failures with a readable reason. */
export function summarizeBulk(results: readonly BulkDecideResult[]): BulkSummary {
  const okIds = results.filter((r) => r.ok).map((r) => r.id);
  const failed = results.filter((r) => !r.ok).map((r) => ({ id: r.id, message: r.message?.trim() || 'رفض الخادم هذا الطلب دون ذكر السبب.' }));
  return { total: results.length, okIds, failed };
}

export function bulkHeadline(s: BulkSummary): string {
  if (!s.total) return 'لم يُحدَّد أي طلب.';
  if (!s.failed.length) return `تمّت الموافقة على ${pluralAr(s.total, APPROVAL_REQUEST_COUNT)}.`;
  if (!s.okIds.length) return `تعذّرت الموافقة على ${pluralAr(s.failed.length, APPROVAL_REQUEST_COUNT)}.`;
  return `تمّت الموافقة على ${s.okIds.length} · تعذّرت ${s.failed.length} (من ${s.total}).`;
}

export interface DiffRow {
  readonly field: string;
  readonly label: string;
  readonly before: string;
  readonly after: string;
  readonly changed: boolean;
}

type Raw = string | number | null | undefined;

const DATE_FIELDS: readonly string[] = ['startDate', 'endDate', 'dueDate'];

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** Composite lists of ids: only their size can be shown. */
const COUNTED_FIELDS: Readonly<Record<string, PluralForms>> = {
  members: { one: 'عضو واحد', two: 'عضوان', few: 'أعضاء', many: 'عضوًا' },
  relations: { one: 'رابط واحد', two: 'رابطان', few: 'روابط', many: 'رابطًا' },
};

export interface ValueLookups {
  readonly userName: (id: string) => string | undefined;
  readonly typeName: (id: string) => string | undefined;
  readonly date: (iso: string) => string;
}

/**
 * Readable text for a snapshot (`before`) or proposed (`after`) value. A snapshot may already hold a name, so on that
 * side text the lookup does not know is kept (it may already be a name). A raw id is never shown.
 */
export function approvalValueText(field: string, value: Raw, side: 'before' | 'after', lookups: ValueLookups): string {
  if (value === null || value === undefined || value === '') return '—';
  const text = String(value);
  if (DATE_FIELDS.includes(field)) return /^\d{4}-\d{2}-\d{2}(T|$)/.test(text) ? lookups.date(text) : text;
  const counted = COUNTED_FIELDS[field];
  if (counted) return GUID.test(text) ? pluralAr(text.split(',').filter(Boolean).length, counted) : text;
  const unknown = (id: string): string => (GUID.test(id) ? '—' : id);
  const user = (id: string): string => lookups.userName(id) ?? (side === 'before' ? unknown(id) : '—');
  switch (field) {
    case 'ownerId':
      return user(text);
    case 'typeId':
      return lookups.typeName(text) ?? unknown(text);
    case 'assigneeIds':
      return text.split(',').filter(Boolean).map(user).join('، ') || '—';
    case 'priority':
      return PRIORITY_LABELS[text as Priority] ?? text;
    case 'parentId':
      return unknown(text);
    default:
      return text;
  }
}

/** Before/after rows for a `sensitive.change` request; `display` turns ids into readable names. */
export function diffRows(
  snapshot: Readonly<Record<string, Raw>>,
  proposed: Readonly<Record<string, Raw>>,
  labelOf: (field: string) => string,
  display: (field: string, value: Raw, side: 'before' | 'after') => string = (_f, v) => (v === null || v === undefined || v === '' ? '—' : String(v)),
): DiffRow[] {
  return Object.keys(proposed).map((field) => {
    const before = display(field, snapshot[field], 'before');
    const after = display(field, proposed[field], 'after');
    // A count or «—» hides which ids are behind it, so equal texts there are compared by their raw values.
    const hidden = field in COUNTED_FIELDS || before.includes('—');
    const changed = before !== after || (hidden && String(snapshot[field] ?? '') !== String(proposed[field] ?? ''));
    return { field, label: labelOf(field), before, after, changed };
  });
}

export const MAX_DELEGATION_DAYS = 90;

export interface DelegationInput {
  readonly fromUserId: string;
  readonly toUserId: string;
  readonly from: string;
  readonly to: string;
  readonly reason: string;
}

/** Client-side mirror of the server delegation rules; returns field -> Arabic message. */
export function validateDelegation(v: DelegationInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!v.toUserId) errors['toUserId'] = 'اختر المفوَّض إليه.';
  else if (v.toUserId === v.fromUserId) errors['toUserId'] = 'لا يمكن التفويض لنفسك.';
  if (!v.from) errors['from'] = 'تاريخ البداية مطلوب.';
  if (!v.to) errors['to'] = 'تاريخ النهاية مطلوب.';
  if (v.from && v.to) {
    const days = (Date.parse(v.to) - Date.parse(v.from)) / DAY + 1;
    if (days < 1) errors['to'] = 'تاريخ النهاية يسبق البداية.';
    else if (days > MAX_DELEGATION_DAYS) errors['to'] = `أقصى مدة للتفويض ${MAX_DELEGATION_DAYS} يومًا.`;
  }
  if (!v.reason.trim()) errors['reason'] = 'السبب مطلوب.';
  return errors;
}

export function toDelegationCreate(v: DelegationInput, asAdminFor: boolean): DelegationCreate {
  return { ...(asAdminFor ? { fromUserId: v.fromUserId } : {}), toUserId: v.toUserId, from: v.from, to: v.to, reason: v.reason.trim() };
}

/** Delegations currently in force on `today` (YYYY-MM-DD). */
export function isInForce(d: Delegation, today: string): boolean {
  return d.active && d.from <= today && today <= d.to;
}
