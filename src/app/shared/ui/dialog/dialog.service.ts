import {
  afterNextRender,
  ApplicationRef,
  ComponentRef,
  createComponent,
  EnvironmentInjector,
  inject,
  Injectable,
  InjectionToken,
  Injector,
  signal,
  Type,
} from '@angular/core';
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

/** Handle to an open dialog, typed by the result it can close with. */
export class DialogRef<TResult = unknown> {
  private readonly closed$ = new Subject<TResult | undefined>();
  /** Emits once with the result (or `undefined` when dismissed), then completes. */
  readonly afterClosed: Observable<TResult | undefined> = this.closed$.asObservable();

  constructor(private readonly destroy: () => void) {}

  close(result?: TResult): void {
    this.closed$.next(result);
    this.closed$.complete();
    this.destroy();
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
 * Generic modal service built on the native `<dialog>` element (focus trap, Escape, top layer for free).
 *
 *   const ref = dialog.open<ProjectForm, ProjectFormData, ProjectSummary>(ProjectForm, { data });
 *   ref.afterClosed.subscribe(project => …);
 *
 * Inside the opened component: `inject(DialogRef<ProjectSummary>)` and `inject(DIALOG_DATA) as ProjectFormData`.
 */
@Injectable({ providedIn: 'root' })
export class DialogService {
  private readonly appRef = inject(ApplicationRef);
  private readonly envInjector = inject(EnvironmentInjector);
  private readonly stack: HTMLDialogElement[] = [];
  /** Topmost open dialog element (null when none); the toast host moves into it so toasts stay usable. */
  readonly topDialog = signal<HTMLDialogElement | null>(null);

  open<TComponent, TData = unknown, TResult = unknown>(
    component: Type<TComponent>,
    options: DialogOptions<TData> = {},
  ): DialogRef<TResult> {
    const host = document.createElement('dialog');
    host.className = 'app-dialog';
    host.style.width = options.width ?? 'min(560px, calc(100vw - 32px))';
    if (options.ariaLabel) host.setAttribute('aria-label', options.ariaLabel);
    if (options.placement === 'top') {
      host.style.marginBlockStart = '12vh';
      host.style.marginBlockEnd = 'auto';
      host.style.setProperty('--dialog-max-h', 'calc(100dvh - 12vh - 32px)');
    }
    document.body.appendChild(host);

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    let componentRef: ComponentRef<TComponent> | null = null;
    const ref: DialogRef<TResult> = new DialogRef<TResult>(() => {
      if (componentRef) {
        this.appRef.detachView(componentRef.hostView);
        componentRef.destroy();
      }
      const i = this.stack.indexOf(host);
      if (i >= 0) this.stack.splice(i, 1);
      this.topDialog.set(this.stack[this.stack.length - 1] ?? null);
      host.close();
      host.remove();
      if (opener?.isConnected) opener.focus();
    });

    const injector = Injector.create({
      parent: this.envInjector,
      providers: [
        { provide: DialogRef, useValue: ref },
        { provide: DIALOG_DATA, useValue: options.data },
      ],
    });

    componentRef = createComponent(component, { environmentInjector: this.envInjector, elementInjector: injector });
    host.appendChild(componentRef.location.nativeElement as HTMLElement);
    this.appRef.attachView(componentRef.hostView);

    const dismissible = options.dismissible ?? true;
    host.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (dismissible) ref.close();
    });
    // Backdrop dismissal needs the press AND the release on the backdrop, so a text selection that
    // starts inside the dialog and ends outside it does not close the form (and lose the user's input).
    let pressedOnBackdrop = false;
    host.addEventListener('mousedown', (e) => {
      pressedOnBackdrop = e.target === host;
    });
    host.addEventListener('click', (e) => {
      const releasedOnBackdrop = e.target === host;
      const closeIt = dismissible && pressedOnBackdrop && releasedOnBackdrop;
      pressedOnBackdrop = false;
      if (closeIt) ref.close();
    });

    host.showModal();
    this.stack.push(host);
    this.topDialog.set(host);
    componentRef.changeDetectorRef.detectChanges();
    this.labelDialog(host);
    // Headings rendered after the first pass (async data, deferred views) still get picked up.
    afterNextRender(() => this.labelDialog(host), { injector: this.envInjector });
    this.focusInitial(host);
    return ref;
  }

  /** Accessible name / description from the dialog shell's heading (`[data-dialog-title]`) and message (`[data-dialog-desc]`). */
  private labelDialog(host: HTMLDialogElement): void {
    if (!host.isConnected) return;
    const title = host.querySelector<HTMLElement>('[data-dialog-title][id]');
    if (title) host.setAttribute('aria-labelledby', title.id);
    const desc = host.querySelector<HTMLElement>('[data-dialog-desc][id]');
    if (desc) host.setAttribute('aria-describedby', desc.id);
  }

  /** First form control in the body, else the heading (made programmatically focusable). */
  private focusInitial(host: HTMLDialogElement): void {
    const control = host.querySelector<HTMLElement>('.db :is(input:not([type="hidden"]), select, textarea):not([disabled])');
    if (control) {
      control.focus();
      return;
    }
    const heading = host.querySelector<HTMLElement>('h1, h2, h3');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }
}
