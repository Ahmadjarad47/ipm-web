import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DocumentTypesApi, DocumentTypeStore } from '@domain/documents/document.api';
import { KindsAdmin, KindsAdminConfig } from '../shared/kinds-admin';

/** «أنواع المستندات» (`settings.manage`, R8): the kinds a project document is filed under. Nothing is deleted: deactivate instead. */
@Component({
  selector: 'app-document-types-page',
  imports: [KindsAdmin],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-kinds-admin [config]="config" />`,
})
export class DocumentTypesPage {
  private readonly store = inject(DocumentTypeStore);
  private readonly api = inject(DocumentTypesApi);

  protected readonly config: KindsAdminConfig = {
    title: 'أنواع المستندات',
    subtitle: 'يختار كاتب المستند نوعه (ملاحظة، مقترح، مواصفات، تقرير…).',
    notice: 'لا يُحذف نوع مستند؛ عطّله ليختفي من الاختيار مع بقاء المستندات القديمة على نوعها. النوع الافتراضي واحد فقط، ويأخذه كل مستند يُحفظ بلا نوع.',
    newTitle: 'نوع مستند جديد',
    editTitle: 'تعديل نوع المستند',
    dialogHint: 'يُختار نوع المستند عند إنشاء مستندات المشاريع وتعديلها.',
    created: 'تم إنشاء نوع المستند',
    saved: 'تم حفظ نوع المستند',
    activated: 'تم تفعيل نوع المستند',
    deactivated: 'تم تعطيل نوع المستند',
    empty: 'لا توجد أنواع مستندات بعد.',
    store: this.store,
    api: { create: (body) => this.api.create(body), update: (id, body, version) => this.api.update(id, body, version) },
  };
}
