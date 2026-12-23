import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Status, Transition } from '@domain/workflow/workflow.models';
import { Icon } from '@shared/ui/icon/icon';

export interface TransitionToggle {
  readonly fromStatusId: string;
  readonly toStatusId: string;
  readonly allowed: boolean;
}

/** From (rows) × To (columns) grid of allowed transitions; allowed cells expose a "rules" button. */
@Component({
  selector: 'app-transition-matrix',
  imports: [Icon, MatButton, MatCheckbox],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../shared/matrix.scss'],
  template: `
    <div class="mx-scroll" tabindex="0" role="region" aria-label="مصفوفة الانتقالات (قابلة للتمرير)">
      <table class="mx">
        <caption class="sr-only">مصفوفة الانتقالات: الصفوف هي الحالة الحالية والأعمدة هي الحالة التالية</caption>
        <thead>
          <tr>
            <th scope="col" class="corner">من (الصفوف) / إلى (الأعمدة)</th>
            @for (to of statuses(); track to.id) {
              <th scope="col" [style.--sw]="to.color"><span class="dot"></span>{{ to.name }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (from of statuses(); track from.id) {
            <tr>
              <th scope="row" [style.--sw]="from.color"><span class="dot"></span>{{ from.name }}</th>
              @for (to of statuses(); track to.id) {
                @let t = find(from.id, to.id);
                <td [class.self]="from.id === to.id" [class.on]="!!t">
                  @if (from.id === to.id) {
                    <span class="muted" aria-hidden="true">—</span>
                  } @else {
                    <div class="cell">
                      <mat-checkbox class="hit" [checked]="!!t" [disabled]="readonly()"
                        [aria-label]="'السماح بالانتقال من ' + from.name + ' إلى ' + to.name"
                        (change)="toggled.emit({ fromStatusId: from.id, toStatusId: to.id, allowed: $event.checked })" />
                      @if (t) {
                        <button type="button" mat-stroked-button class="rule" [class.has]="hasRules(t)" (click)="editRule.emit(t)"
                          [attr.aria-label]="'قواعد الانتقال من ' + from.name + ' إلى ' + to.name + (hasRules(t) ? ' (توجد قواعد)' : '') + (roleRules(t) ? ' (مقيّد بـ ' + roleRules(t) + ' من الأدوار)' : '')">
                          قواعد
                          @if (roleRules(t); as n) { <span class="roles-badge" aria-hidden="true"><app-icon name="shield" size="sm" />{{ n }}</span> }
                        </button>
                      }
                    </div>
                  }
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
    <ul class="legend" aria-label="دليل المصفوفة">
      <li><span class="leg-box on" aria-hidden="true"><app-icon name="check" size="sm" /></span> انتقال مسموح · زر «قواعد» لإضافة شروط للانتقال</li>
      <li><span class="rule has">قواعد</span> توجد شروط (صلاحية، مكلَّف، موافقة، اعتماديات، أدوار)</li>
      <li><span class="roles-badge"><app-icon name="shield" size="sm" />2</span> عدد قواعد الأدوار التي تقيّد من يحق له الانتقال</li>
      <li>— الحالة نفسها (غير مسموح)</li>
    </ul>
  `,
  styles: `
    .cell { display: inline-flex; align-items: center; gap: 6px; }
    button.rule { --mat-button-outlined-container-height: var(--control-h-sm); --mat-button-outlined-container-shape: var(--control-radius-sm); padding-inline: 10px; font-size: var(--fs-xs); }
    button.rule.has { --mat-button-outlined-outline-color: var(--c-gold-500); --mat-button-outlined-label-text-color: var(--c-gold-600); background: var(--c-gold-100); font-weight: 700; }
    span.rule { padding: 1px 10px; border: 1px solid var(--c-border-strong); border-radius: var(--r-pill); font-size: var(--fs-xs); }
    .roles-badge { display: inline-flex; align-items: center; gap: 2px; margin-inline-start: 4px; padding: 0 6px; border-radius: var(--r-pill); background: var(--c-primary); color: var(--c-on-primary); font-size: 10px; font-weight: 700; line-height: 16px; }
    span.rule.has { border-color: var(--c-gold-500); background: var(--c-gold-100); color: var(--c-gold-600); font-weight: 700; }
    .legend { margin-block-start: var(--s-3); }
    @media (pointer: coarse) {
      button.rule { min-inline-size: 44px; padding-inline: var(--s-3); }
    }
  `,
})
export class TransitionMatrix {
  readonly statuses = input.required<readonly Status[]>();
  readonly transitions = input.required<readonly Transition[]>();
  readonly readonly = input(false);

  readonly toggled = output<TransitionToggle>();
  readonly editRule = output<Transition>();

  protected find(from: string, to: string): Transition | undefined {
    return this.transitions().find((t) => t.fromStatusId === from && t.toStatusId === to);
  }

  protected hasRules(t: Transition): boolean {
    return !!(t.permission || t.requiresAssignee || t.requiresApproval || t.blockedByOpenDependencies || t.rules?.length);
  }

  /** How many role rules restrict the transition (0 = open to anyone with workflow.transition). */
  protected roleRules(t: Transition): number {
    return t.rules?.length ?? 0;
  }
}
