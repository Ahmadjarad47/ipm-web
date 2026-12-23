import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { isNotAvailable } from '@core/models/api-error.model';
import { rxResource } from '@core/state/safe-resource';
import {
  isLongChange,
  OpenProjectChange,
  OpenProjectHistoryApi,
  OpenProjectHistoryEntry,
  OpenProjectHistorySubject,
  openProjectFieldLabel,
  openProjectValue,
} from '@domain/activity/openproject-history';
import { AppDatePipe } from '@shared/pipes/pipes';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';

/**
 * «السجل من OpenProject»: the read-only journal imported with the data (R6), newest first. Renders nothing while loading and when the
 * subject has no imported history, so pages created in IPM never show an empty section.
 *   <app-openproject-history subject="work-item" [subjectId]="item.id" />
 */
@Component({
  selector: 'app-openproject-history',
  imports: [AppDatePipe, ErrorState, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (history.error() && !missing()) {
      <section class="op" aria-labelledby="op-title">
        <h3 class="section-title" id="op-title"><app-icon name="history" /> السجل من OpenProject</h3>
        <app-error-state title="تعذّر تحميل سجل OpenProject" (retry)="history.reload()" />
      </section>
    } @else if (entries().length) {
      <section class="op" aria-labelledby="op-title">
        <h3 class="section-title" id="op-title"><app-icon name="history" /> السجل من OpenProject</h3>
        <p class="muted note">تغييرات نُقلت من OpenProject كما سُجّلت هناك؛ للقراءة فقط.</p>
        <ol class="log">
          @for (e of entries(); track e.id) {
            <li>
              <p><strong>{{ e.actorName || 'مستخدم غير معروف' }}</strong> <small class="muted">{{ e.at | appDate: true }} · نسخة {{ e.version }}</small></p>
              @if (e.changes.length) {
                <ul class="changes">
                  @for (c of e.changes; track $index) {
                    <li>
                      @if (long(c)) {
                        <details>
                          <summary><span class="muted">{{ label(c.field) }}:</span> تغيّر النص (اضغط للعرض)</summary>
                          <div class="diff">
                            <div><span class="muted">قبل</span><del dir="auto">{{ value(c.from) }}</del></div>
                            <div><span class="muted">بعد</span><ins dir="auto">{{ value(c.to) }}</ins></div>
                          </div>
                        </details>
                      } @else {
                        <span class="muted">{{ label(c.field) }}:</span> <del dir="auto">{{ value(c.from) }}</del> ← <ins dir="auto">{{ value(c.to) }}</ins>
                      }
                    </li>
                  }
                </ul>
              } @else {
                <small class="muted">بدون تغيير في الحقول (تعليق أو حفظ فقط).</small>
              }
            </li>
          }
        </ol>
      </section>
    }
  `,
  styles: `
    .op { display: grid; gap: var(--s-2); margin-block-start: var(--s-5); padding-block-start: var(--s-4); border-block-start: 1px solid var(--c-border); }
    .op .section-title { display: flex; align-items: center; gap: var(--s-2); margin: 0; }
    .note { margin: 0; font-size: var(--fs-sm); }
    .log { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-3); }
    .log > li p { margin: 0; }
    .changes { margin: 4px 0 0; padding: 0; list-style: none; font-size: var(--fs-sm); display: grid; gap: 2px; }
    del { color: var(--c-danger); text-decoration: line-through; overflow-wrap: anywhere; }
    ins { color: var(--c-success); text-decoration: none; overflow-wrap: anywhere; }
    summary { cursor: pointer; }
    .diff { display: grid; gap: var(--s-2); margin-block-start: var(--s-2); padding: var(--s-2) var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface-2); }
    .diff > div { display: grid; gap: 2px; }
    .diff del, .diff ins { white-space: pre-wrap; max-block-size: 320px; overflow: auto; }
    small { font-size: var(--fs-xs); }
  `,
})
export class OpenProjectHistory {
  private readonly api = inject(OpenProjectHistoryApi);

  readonly subject = input.required<OpenProjectHistorySubject>();
  readonly subjectId = input.required<string>();

  /** The server has no OpenProject history at all: nothing to show, and nothing to report. */
  protected readonly missing = computed(() => isNotAvailable(this.history.error()));

  protected readonly history = rxResource({
    params: () => ({ subject: this.subject(), id: this.subjectId() }),
    stream: ({ params }) => this.api.forSubject(params.subject, params.id),
    defaultValue: [] as readonly OpenProjectHistoryEntry[],
  });
  protected readonly entries = computed(() => this.history.value());

  protected label(field: string): string {
    return openProjectFieldLabel(field);
  }

  protected value(v: string | null): string {
    return openProjectValue(v);
  }

  protected long(c: OpenProjectChange): boolean {
    return isLongChange(c);
  }
}
