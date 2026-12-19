import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PROJECT_HEALTH_LABELS, ProjectHealth } from '@domain/projects/project.models';
import { Badge, BadgeTone } from '@shared/ui/badge/badge';

/** Colour of each project health value (fixed meaning, like OpenProject's project status). */
export const HEALTH_TONES: Readonly<Record<ProjectHealth, BadgeTone>> = {
  'on-track': 'success',
  'at-risk': 'warning',
  'off-track': 'danger',
  'not-started': 'info',
  finished: 'emerald',
  discontinued: 'neutral',
};

/** «حالة السير» pill; nothing set shows «غير محدد» only when `showEmpty` is on. */
@Component({
  selector: 'app-project-health',
  imports: [Badge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (health(); as h) {
      <app-badge [tone]="tones[h]" [dot]="true" [attr.title]="note() || null">{{ labels[h] }}</app-badge>
    } @else if (showEmpty()) {
      <span class="muted">غير محدد</span>
    }
  `,
})
export class ProjectHealthPill {
  readonly health = input<ProjectHealth | null | undefined>(null);
  readonly note = input<string>('');
  readonly showEmpty = input(false);
  protected readonly labels = PROJECT_HEALTH_LABELS;
  protected readonly tones = HEALTH_TONES;
}
