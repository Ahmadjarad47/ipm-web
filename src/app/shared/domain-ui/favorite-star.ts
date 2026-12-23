import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectsApi } from '@domain/projects/project.api';
import { Icon, IconSize } from '@shared/ui/icon/icon';

/** Star that adds a project to the caller's favorites («المفضّلة») or takes it out (R10). Shows the change at once and undoes it on failure. */
@Component({
  selector: 'app-favorite-star',
  imports: [MatButtonModule, MatTooltip, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" mat-icon-button class="star" data-no-row [class.on]="on()" [disabled]="busy()" [attr.aria-pressed]="on()"
      [attr.aria-label]="(on() ? 'إزالة من المفضّلة: ' : 'إضافة إلى المفضّلة: ') + name()" [matTooltip]="on() ? 'إزالة من المفضّلة' : 'إضافة إلى المفضّلة'"
      (click)="$event.stopPropagation(); toggle()">
      <app-icon name="star" [size]="size()" [filled]="on()" />
    </button>
  `,
  styles: `
    :host { display: inline-flex; }
    .star { color: var(--c-muted); }
    .star.on { color: var(--c-gold-500); }
  `,
})
export class FavoriteStar {
  private readonly api = inject(ProjectsApi);
  private readonly toast = inject(ToastService);

  readonly projectId = input.required<string>();
  readonly favorite = input.required<boolean>();
  /** The project's name, for the accessible label. */
  readonly name = input('');
  readonly size = input<IconSize>('md');
  /** The new state, once the server accepted it. */
  readonly changed = output<boolean>();

  protected readonly on = linkedSignal(() => this.favorite());
  protected readonly busy = signal(false);

  protected toggle(): void {
    const next = !this.on();
    this.on.set(next);
    this.busy.set(true);
    this.api.setFavorite(this.projectId(), next).subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success(next ? 'أُضيف المشروع إلى المفضّلة' : 'أُزيل المشروع من المفضّلة');
        this.changed.emit(next);
      },
      error: () => {
        this.busy.set(false);
        this.on.set(!next);
      },
    });
  }
}
