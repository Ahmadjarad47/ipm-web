/**
 * Moves focus to the first invalid, enabled control of the form with the given DOM id (call right after `markAllAsTouched()`).
 * Group-level failures have no invalid control (e.g. «pick at least one type»): it then falls back to the first visible
 * error message (`[role="alert"]`), made focusable on the fly so keyboard and screen-reader users land on it.
 */
export function focusFirstInvalid(formId: string): void {
  const form = document.getElementById(formId);
  if (!form) return;
  const control = form.querySelector<HTMLElement>(
    'input.ng-invalid:not(:disabled), select.ng-invalid:not(:disabled), mat-select.ng-invalid:not(.mat-mdc-select-disabled), textarea.ng-invalid:not(:disabled), [aria-invalid="true"]:not(:disabled)',
  );
  if (control) {
    control.focus();
    return;
  }
  // Error messages render in the next change-detection pass, so look again after it.
  setTimeout(() => {
    const message = form.querySelector<HTMLElement>('[role="alert"]');
    if (!message) return;
    message.tabIndex = -1;
    message.focus();
  });
}
