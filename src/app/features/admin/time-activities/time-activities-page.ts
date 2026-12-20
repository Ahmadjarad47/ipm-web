import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TimeActivitiesApi, TimeActivityStore } from '@domain/time/time.api';
import { KindsAdmin, KindsAdminConfig } from '../shared/kinds-admin';

/** «أنواع النشاط» (`settings.manage`): the kinds of activity time is logged against. Nothing is deleted: deactivate instead. */
@Component({
  selector: 'app-time-activities-page',
  imports: [KindsAdmin],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-kinds-admin [config]="config" />`,
})
export class TimeActivitiesPage {
  private readonly store = inject(TimeActivityStore);
  private readonly api = inject(TimeActivitiesApi);

  protected readonly config: KindsAdminConfig = {
    title: 'أنواع النشاط',
    subtitle: 'يختار الموظف نوع النشاط عند تسجيل الوقت على عمل (تطوير، اختبار، دعم…).',
    notice: 'لا يُحذف نوع نشاط مستخدم؛ عطّله ليختفي من الاختيار مع بقاء السجلات القديمة. النوع الافتراضي واحد فقط ويُختار تلقائيًا عند تسجيل وقت جديد.',
    newTitle: 'نوع نشاط جديد',
    editTitle: 'تعديل نوع النشاط',
    dialogHint: 'يُختار نوع النشاط عند تسجيل الوقت على الأعمال.',
    created: 'تم إنشاء نوع النشاط',
    saved: 'تم حفظ نوع النشاط',
    activated: 'تم تفعيل نوع النشاط',
    deactivated: 'تم تعطيل نوع النشاط',
    empty: 'لا توجد أنواع نشاط بعد.',
    store: this.store,
    api: { create: (body) => this.api.create(body), update: (id, body, version) => this.api.update(id, body, version) },
  };
}
