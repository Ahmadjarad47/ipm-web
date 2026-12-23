import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { EmptyState } from '@shared/ui/empty-state/empty-state';

@Component({
  selector: 'app-forbidden-page',
  imports: [EmptyState, RouterLink, MatButtonModule, MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined"><mat-card-content>
      <app-empty-state [heading]="true" icon="lock" title="لا تملك صلاحية الوصول" text="هذه الصفحة تتطلب صلاحية غير ممنوحة لحسابك. تواصل مع مدير النظام إن كنت تحتاجها.">
        <a mat-flat-button routerLink="/dashboard">العودة للوحة القيادة</a>
      </app-empty-state>
    </mat-card-content></mat-card>
  `,
})
export class ForbiddenPage {}

@Component({
  selector: 'app-not-found-page',
  imports: [EmptyState, RouterLink, MatButtonModule, MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined"><mat-card-content>
      <app-empty-state [heading]="true" icon="search" title="الصفحة غير موجودة" text="الرابط غير صحيح أو أن العمل لم يعد متاحًا لك.">
        <a mat-flat-button routerLink="/dashboard">العودة للوحة القيادة</a>
      </app-empty-state>
    </mat-card-content></mat-card>
  `,
})
export class NotFoundPage {}

@Component({
  selector: 'app-server-error-page',
  imports: [EmptyState, RouterLink, MatButtonModule, MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined"><mat-card-content>
      <app-empty-state [heading]="true" icon="alert" title="حدث خطأ في الخادم" text="تعذّر إكمال طلبك الآن. جرّب مرة أخرى بعد قليل، وإن استمرت المشكلة تواصل مع مدير النظام.">
        <button type="button" mat-flat-button (click)="retry()">إعادة المحاولة</button>
        <a mat-stroked-button routerLink="/dashboard">العودة للوحة القيادة</a>
      </app-empty-state>
    </mat-card-content></mat-card>
  `,
})
export class ServerErrorPage {
  protected retry(): void {
    window.location.assign('/');
  }
}

@Component({
  selector: 'app-offline-page',
  imports: [EmptyState, MatButtonModule, MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:online)': 'retry()' },
  template: `
    <mat-card appearance="outlined"><mat-card-content>
      <app-empty-state [heading]="true" icon="alert" title="لا يوجد اتصال بالإنترنت" text="تعذّر تحميل الصفحة لأنك غير متصل. ستُعاد المحاولة تلقائيًا عند عودة الاتصال.">
        <button type="button" mat-flat-button (click)="retry()">إعادة المحاولة</button>
      </app-empty-state>
    </mat-card-content></mat-card>
  `,
})
export class OfflinePage {
  protected retry(): void {
    if (navigator.onLine) window.location.assign('/');
  }
}
