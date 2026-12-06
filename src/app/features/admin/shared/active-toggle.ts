import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatSlideToggle, MatSlideToggleChange } from '@angular/material/slide-toggle';

/** Switch used by every admin list to (de)activate a record — config is never deleted. */
@Component({
  selector: 'app-active-toggle',
  imports: [MatSlideToggle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<mat-slide-toggle [checked]="checked()" [disabled]="disabled()" [aria-label]="label()" hideIcon (change)="onChange($event)" />`,
})
export class ActiveToggle {
  readonly checked = input.required<boolean>();
  readonly label = input('تفعيل');
  readonly disabled = input(false);
  readonly toggled = output<boolean>();

  protected onChange(event: MatSlideToggleChange): void {
    // Keep the UI bound to the model: the parent re-renders after the server confirms.
    this.toggled.emit(event.checked);
    event.source.checked = this.checked();
  }
}
