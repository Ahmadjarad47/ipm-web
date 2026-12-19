import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatTooltip } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectsApi } from '@domain/projects/project.api';
import { PROJECT_HEALTH_LABELS, PROJECT_HEALTHS, ProjectHealth, ProjectSummary } from '@domain/projects/project.models';
import { ProjectHealthPill } from '@shared/domain-ui/project-health';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DIALOG_WIDTH, DialogRef, DialogService } from '@shared/ui/dialog/dialog.service';
import { Icon } from '@shared/ui/icon/icon';

export interface HealthDialogData {
  readonly project: ProjectSummary;
}

const NOTE_MAX = 4000;

/** Sets «حالة السير» and its explanation. Independent of the lifecycle status: no workflow, no approval. */
@Component({
  selector: 'app-health-dialog',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatRadioModule, DialogShell, ProjectHealthPill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="حالة سير المشروع" subtitle="مستقلة عن حالة المشروع ولا تمر بسير عمل أو موافقة.">
      <form id="health-form" class="stack" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-radio-group class="choices" aria-label="حالة السير" [value]="health()" (change)="health.set($event.value)">
          @for (h of healths; track h) {
            <mat-radio-button [value]="h"><app-project-health [health]="h" /></mat-radio-button>
          }
          <mat-radio-button [value]="null"><span class="muted">غير محدد</span></mat-radio-button>
        </mat-radio-group>
        <mat-form-field>
          <mat-label>الشرح</mat-label>
          <textarea matInput rows="4" [attr.maxlength]="noteMax" [value]="note()" (input)="note.set($any($event.target).value)"></textarea>
          <mat-hint align="end">{{ note().length }} / {{ noteMax }}</mat-hint>
        </mat-form-field>
        @if (error(); as e) {
          <p class="error-text" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="health-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .choices { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--s-2); }
    mat-form-field { inline-size: 100%; }
  `,
})
export class HealthDialog {
  protected readonly ref = inject<DialogRef<ProjectSummary>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as HealthDialogData;
  private readonly api = inject(ProjectsApi);

  protected readonly healths = PROJECT_HEALTHS;
  protected readonly noteMax = NOTE_MAX;
  protected readonly health = signal<ProjectHealth | null>(this.data.project.health);
  protected readonly note = signal(this.data.project.healthNote);
  protected readonly saving = signal(false);
  protected readonly error = signal('');

  protected save(): void {
    const p = this.data.project;
    this.saving.set(true);
    this.error.set('');
    this.api.setHealth(p.id, { health: this.health(), note: this.note().trim() }, p.version).subscribe({
      next: (saved) => this.ref.close(saved),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (e.status === 409 || e.status === 412) this.ref.close();
        else this.error.set(Object.values(e.details ?? {})[0] ?? e.message);
      },
    });
  }
}

/** Side card on the project page: health pill, its note, who set it and when; edited through `HealthDialog`. */
@Component({
  selector: 'app-project-health-card',
  imports: [MatButtonModule, MatCardModule, MatTooltip, RouterLink, Icon, ProjectHealthPill, AppDatePipe, UserNamePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content class="stack">
        <div class="head">
          <h2 class="section-title"><app-icon name="target" [size]="16" /> حالة السير</h2>
          <span class="spacer"></span>
          @if (canEdit()) {
            <button type="button" mat-icon-button (click)="edit()" aria-label="تعديل حالة السير" matTooltip="تعديل حالة السير"><app-icon name="edit" [size]="15" /></button>
          }
        </div>
        <app-project-health [health]="project().health" [showEmpty]="true" />
        @if (project().healthNote) {
          <p class="note" dir="auto">{{ project().healthNote }}</p>
        }
        @if (project().healthUpdatedAt) {
          <small class="muted">
            آخر تحديث {{ project().healthUpdatedAt | appDate: true }}
            @if (project().healthUpdatedBy; as by) { — {{ by | userName }} }
          </small>
        }
      </mat-card-content>
    </mat-card>

    @if (project().children.length) {
      <mat-card appearance="outlined">
        <mat-card-content class="stack">
          <h2 class="section-title"><app-icon name="tree" [size]="16" /> المشاريع الفرعية ({{ project().children.length }})</h2>
          <ul class="children">
            @for (c of project().children; track c.id) {
              <li><a [routerLink]="['/projects', c.id]"><span class="ltr code">{{ c.code }}</span> {{ c.name }}</a></li>
            }
          </ul>
          @if (hiddenChildren()) {
            <small class="muted">مشاريع فرعية أخرى لا تملك صلاحية عرضها: {{ hiddenChildren() }}</small>
          }
        </mat-card-content>
      </mat-card>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--s-4); }
    .head { display: flex; align-items: center; gap: var(--s-2); }
    .head h2 { margin: 0; }
    .note { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    small { font-size: var(--fs-xs); }
    .children { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
    .children a { display: inline-flex; gap: var(--s-2); align-items: baseline; }
    .code { font-weight: 700; color: var(--c-gold-600); }
  `,
})
export class ProjectHealthCard {
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);

  readonly project = input.required<ProjectSummary>();
  readonly changed = output<void>();

  protected readonly canEdit = computed(() => !this.project().archived && this.auth.can('projects.edit', this.project().id));
  /** `childCount` counts every sub-project; `children` only the visible ones. */
  protected readonly hiddenChildren = computed(() => Math.max(0, this.project().childCount - this.project().children.length));

  protected edit(): void {
    this.dialog
      .open<HealthDialog, HealthDialogData, ProjectSummary>(HealthDialog, { data: { project: this.project() }, width: DIALOG_WIDTH.sm })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success(`حالة السير: ${saved.health ? PROJECT_HEALTH_LABELS[saved.health] : 'غير محدد'}`);
        this.changed.emit();
      });
  }
}
