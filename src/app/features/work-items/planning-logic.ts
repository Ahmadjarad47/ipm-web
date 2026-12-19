import { extensionOf } from '@domain/attachments/attachment.models';
import { WorkItemPlanning } from '@domain/work-items/work-item.models';

/** Largest hour value the server stores (numeric(8,2), R13). */
export const MAX_HOURS = 99999;

/** Hours as typed: empty is `null`, otherwise a number rounded to two decimals; `NaN` when it is not a number. */
export function parseHours(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().replace('،', '.').replace(',', '.');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Number.NaN;
}

/** A percent as typed: empty is `null`, otherwise an integer; `NaN` when it is not a number. */
export function parsePercent(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? Math.round(n) : Number.NaN;
}

/** Client checks of the planning set (the server re-checks R13/R14); messages keyed like the API's field names. */
export function planningProblems(p: WorkItemPlanning, progressFromStatus: boolean): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const hours = (key: 'estimateHours' | 'remainingHours', value: number | null): void => {
    if (value === null) return;
    if (Number.isNaN(value)) out[key] = 'أدخل رقمًا';
    else if (value < 0) out[key] = 'لا تكون الساعات سالبة';
    else if (value > MAX_HOURS) out[key] = `الحد الأعلى ${MAX_HOURS} ساعة`;
  };
  hours('estimateHours', p.estimateHours);
  hours('remainingHours', p.remainingHours);
  if (!out['estimateHours'] && !out['remainingHours'] && p.estimateHours !== null && p.remainingHours !== null && p.remainingHours > p.estimateHours) {
    out['remainingHours'] = 'المتبقي لا يتجاوز التقدير';
  }
  if (!progressFromStatus && p.progressPercent !== null) {
    if (Number.isNaN(p.progressPercent)) out['progressPercent'] = 'أدخل رقمًا';
    else if (p.progressPercent < 0 || p.progressPercent > 100) out['progressPercent'] = 'النسبة بين 0 و 100';
  }
  return out;
}

/** «12.5 س»; `null` shows a dash. */
export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return '—';
  const text = Number.isInteger(hours) ? String(hours) : hours.toFixed(2).replace(/0$/, '');
  return `${text} س`;
}

const IMAGE_EXTENSIONS: readonly string[] = ['png', 'jpg', 'jpeg', 'gif'];
const VIDEO_EXTENSIONS: readonly string[] = ['mp4', 'webm'];

/** Previewed inline as a thumbnail (the server serves these with `?inline=true`; svg never is). */
export function isPreviewableImage(fileName: string, contentType = ''): boolean {
  return IMAGE_EXTENSIONS.includes(extensionOf(fileName)) || /^image\/(png|jpe?g|gif)$/i.test(contentType);
}

/** Played in the page with a <video> element. */
export function isPlayableVideo(fileName: string, contentType = ''): boolean {
  return VIDEO_EXTENSIONS.includes(extensionOf(fileName)) || /^video\/(mp4|webm)$/i.test(contentType);
}
