import { EnvironmentInjector, inject, Injectable, InjectionToken, Injector, Type } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Observable, Subject } from 'rxjs';

/** Standard dialog widths for `DialogOptions.width`. Never wider than the viewport minus a 16px gutter. */
export const DIALOG_WIDTH = {
  sm: 'min(480px, calc(100vw - 32px))',
  md: 'min(640px, calc(100vw - 32px))',
  lg: 'min(860px, calc(100vw - 32px))',
} as const;

let nextDialogId = 0;

/** Unique, stable DOM id for wiring `aria-labelledby` / `aria-describedby` inside dialogs. */
export function uniqueDialogId(prefix: string): string {
  return `${prefix}-${++nextDialogId}`;
}

/** Data passed to the opened component; read it with `inject(DIALOG_DATA)`. */
export const DIALOG_DATA = new InjectionToken<unknown>('DIALOG_DATA');

/** Handle to an open dialog, typed by the result it can close with. A thin wrapper over Material's `MatDialogRef`. */
export class DialogRef<TResult = unknown> {
  private matRef: MatDialogRef<unknown, TResult | undefined> | null = null;
  private pending: { result: TResult | undefined } | null = null;
  private readonly closed$ = new Subject<TResult | undefined>();
  /** Emits once with the result (or `undefined` when dismissed), then completes. */
  readonly afterClosed: Observable<TResult | undefined> = this.closed$.asObservable();

  /** Called by `DialogService` once Material has created the dialog. */
  bind(matRef: MatDialogRef<unknown, TResult | undefined>): void {
    this.matRef = matRef;
    matRef.afterClosed().subscribe({
      next: (result) => this.closed$.next(result),
      complete: () => this.closed$.complete(),
    });
    // Closed from inside the component's constructor, before Material handed back its ref.
    if (this.pending) matRef.close(this.pending.result);
  }

  close(result?: TResult): void {
    if (this.matRef) this.matRef.close(result);
    else this.pending = { result };
  }
}

export interface DialogOptions<TData> {
  readonly data?: TData;
  /** CSS width; use `DIALOG_WIDTH.sm | md | lg`. Defaults to 560px. */
  readonly width?: string;
  /** Accessible name for dialogs without an `<app-dialog-shell>` heading. */
  readonly ariaLabel?: string;
  /** `top` anchors the dialog near the top edge (search palettes) so it does not jump as its content changes. */
  readonly placement?: 'center' | 'top';
  /** Close on backdrop click / Escape. Default true. */
  readonly dismissible?: boolean;
}

/**
 * Generic modal service built on Angular Material's `MatDialog` (focus trap, Escape, backdrop, scroll lock).
 *
 *   const ref = dialog.open<ProjectForm, ProjectFormData, ProjectSummary>(ProjectForm, { data });
 *   ref.afterClosed.subscribe(project => …);
 *
 * Inside the opened component: `inject(DialogRef<ProjectSummary>)` and `inject(DIALOG_DATA) as ProjectFormData`.
 */
@Injectable({ providedIn: 'root' })
export class DialogService {
  private readonly matDialog = inject(MatDialog);
  private readonly envInjector = inject(EnvironmentInjector);

  open<TComponent, TData = unknown, TResult = unknown>(
    component: Type<TComponent>,
    options: DialogOptions<TData> = {},
  ): DialogRef<TResult> {
    const ref = new DialogRef<TResult>();
    const injector = Injector.create({
      parent: this.envInjector,
      providers: [
        { provide: DialogRef, useValue: ref },
        { provide: DIALOG_DATA, useValue: options.data },
      ],
    });
    const top = options.placement === 'top';
    const matRef = this.matDialog.open<TComponent, TData, TResult | undefined>(component, {
      injector,
      width: options.width ?? 'min(560px, calc(100vw - 32px))',
      maxWidth: 'calc(100vw - 32px)',
      ariaLabel: options.ariaLabel,
      disableClose: options.dismissible === false,
      autoFocus: false,
      restoreFocus: true,
      panelClass: top ? ['app-dialog', 'app-dialog--top'] : 'app-dialog',
      backdropClass: 'app-dialog-backdrop',
      position: top ? { top: '12vh' } : undefined,
    });
    ref.bind(matRef as MatDialogRef<unknown, TResult | undefined>);

    // The component's template renders now, so the first control / heading can take focus synchronously.
    matRef.componentRef?.changeDetectorRef.detectChanges();
    const container = (matRef.componentRef?.location.nativeElement as HTMLElement | undefined)?.closest<HTMLElement>('.mat-mdc-dialog-container') ?? document.getElementById(matRef.id);
    if (container) {
      this.labelDialog(container);
      this.focusInitial(container);
      // Headings rendered after the first pass (async data, deferred views) still get picked up.
      queueMicrotask(() => this.labelDialog(container));
    }
    return ref;
  }

  /** Accessible name / description from the dialog shell's heading (`[data-dialog-title]`) and message (`[data-dialog-desc]`). */
  private labelDialog(container: HTMLElement): void {
    if (!container.isConnected) return;
    if (!container.hasAttribute('aria-label') && !container.hasAttribute('aria-labelledby')) {
      const title = container.querySelector<HTMLElement>('[data-dialog-title][id]');
      if (title) container.setAttribute('aria-labelledby', title.id);
    }
    const desc = container.querySelector<HTMLElement>('[data-dialog-desc][id]');
    if (desc) container.setAttribute('aria-describedby', desc.id);
  }

  /** First form control in the body, else the heading (made programmatically focusable). */
  private focusInitial(container: HTMLElement): void {
    const control = container.querySelector<HTMLElement>(
      '.db :is(input:not([type="hidden"]), select, textarea, .mat-mdc-select):not([disabled]):not(.mat-mdc-select-disabled)',
    );
    if (control) {
      control.focus();
      return;
    }
    const heading = container.querySelector<HTMLElement>('h1, h2, h3');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }
}
