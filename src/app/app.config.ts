import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, ErrorHandler, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  provideRouter,
  RedirectCommand,
  Router,
  TitleStrategy,
  withComponentInputBinding,
  withInMemoryScrolling,
  withNavigationErrorHandler,
  withViewTransitions,
} from '@angular/router';
import { skipSamePageTransition } from '@core/layout/page-transition';
import { AppErrorHandler } from '@core/layout/app-error-handler';
import { AppTitleStrategy } from '@core/layout/title-strategy';
import { AuthService } from '@core/auth/auth.service';
import { authTokenInterceptor, correlationIdInterceptor, errorInterceptor, invalidationInterceptor, refreshInterceptor } from '@core/http/interceptors';
import { MAT_DATE_LOCALE, MAT_RIPPLE_GLOBAL_OPTIONS } from '@angular/material/core';
import { provideArabicDateAdapter } from '@core/i18n/arabic-date-adapter';
import { MAT_DIALOG_DEFAULT_OPTIONS } from '@angular/material/dialog';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { MAT_TOOLTIP_DEFAULT_OPTIONS } from '@angular/material/tooltip';
import { ArabicPaginatorIntl } from '@shared/ui/paginator/arabic-paginator-intl';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // A returning user gets the session back from the refresh cookie before the first screen is chosen.
    provideAppInitializer(() => inject(AuthService).initialize()),
    { provide: TitleStrategy, useClass: AppTitleStrategy },
    { provide: ErrorHandler, useClass: AppErrorHandler },
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' }),
      // Page changes cross-fade the main content (styles/_motion.scss); the shell stays still.
      withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: skipSamePageTransition }),
      // Failed lazy chunks / resolvers: offline page when disconnected, otherwise the 500 page (NFR-11).
      withNavigationErrorHandler(() => {
        const router = inject(Router);
        return new RedirectCommand(router.parseUrl(navigator.onLine ? '/error' : '/offline'));
      }),
    ),
    // Angular Material defaults (theme lives in src/styles/_material.scss).
    provideArabicDateAdapter(),
    // Arabic month/day names with Latin digits, matching the YYYY-MM-DD dates used across the app.
    { provide: MAT_DATE_LOCALE, useValue: 'ar-u-nu-latn' },
    // Itqan field anatomy: the label always sits above the box (styled in src/styles/_itqan.scss).
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { appearance: 'outline', subscriptSizing: 'dynamic', floatLabel: 'always' } },
    // Itqan controls have no ripple: hover and focus states only.
    { provide: MAT_RIPPLE_GLOBAL_OPTIONS, useValue: { disabled: true } },
    { provide: MAT_TOOLTIP_DEFAULT_OPTIONS, useValue: { showDelay: 300, hideDelay: 0, touchendHideDelay: 1000 } },
    { provide: MAT_DIALOG_DEFAULT_OPTIONS, useValue: { autoFocus: 'first-tabbable', restoreFocus: true, hasBackdrop: true } },
    { provide: MatPaginatorIntl, useClass: ArabicPaginatorIntl },
    provideHttpClient(
      withInterceptors([
        correlationIdInterceptor,
        authTokenInterceptor,
        invalidationInterceptor,
        errorInterceptor,
        // Below the error interceptor: a 401 is renewed once here, and only a failed renewal reaches the logout above.
        refreshInterceptor,
      ]),
    ),
  ],
};
