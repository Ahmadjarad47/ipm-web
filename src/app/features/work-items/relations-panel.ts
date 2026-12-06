import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@core/state/safe-resource';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { CreateDto } from '@core/models/entity.model';
import { ToastService } from '@core/notifications/toast.service';
import { RelationsApi, RelationTypeLookup, WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { WorkItem, WorkItemRelation } from '@domain/work-items/work-item.models';
import { StatusBadge, TypeChip } from '@shared/domain-ui/domain-ui';
import { Badge } from '@shared/ui/badge/badge';
import { Icon } from '@shared/ui/icon/icon';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { pluralAr } from '@shared/util/plural-ar';
import { asApiError, ltr, relationPairAllowed, WORK_ITEM_COUNT } from './work-item-utils';

interface RelationRow {
  readonly relation: WorkItemRelation;
  /** `null` when the other end could not be loaded (deleted, or no permission to see it). */
  readonly other: WorkItem | null;
  /** The lookup failed for a reason other than 403/404, so the row can be retried. */
  readonly failed?: boolean;
}

interface RelationLine extends RelationRow {
  readonly label: string;
  readonly outgoing: boolean;
}

/** How many candidates the target picker loads. */
const CANDIDATE_LIMIT = 20;

/** Create payload plus the optimistic-concurrency versions of both ends (FR-REL-13). */
type RelationCreate = CreateDto<WorkItemRelation> & { readonly sourceVersion: number; readonly targetVersion: number };

let nextId = 0;

/** Relations of one item (FR-REL-03..06, 14): labels depend on direction, add and delete. */
@Component({
  selector: 'app-relations-panel',
  imports: [RouterLink, StatusBadge, TypeChip, Icon, Badge, ErrorState, Skeleton, MatAutocompleteModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      @if (rows.error()) {
        <app-error-state title="تعذّر تحميل الروابط" (retry)="rows.reload()" />
      } @else if (rows.isLoading() && !views().length) {
        <app-skeleton variant="lines" [count]="3" />
      }
      @for (v of views(); track v.relation.id) {
        <div class="row rel">
          <strong class="label">{{ v.label }}</strong>
          @if (v.other; as other) {
            <app-type-chip [typeId]="other.typeId" [iconOnly]="true" />
            <a [routerLink]="['/work-items', other.id]"><span class="ltr">{{ other.ref }}</span> {{ other.title }}</a>
            @if (other.archived) {
              <app-badge tone="warning">مؤرشف</app-badge>
            }
            <span class="spacer"></span>
            <app-status-badge [statusId]="other.statusId" />
          } @else if (v.failed) {
            <span class="error-text">تعذّر التحميل</span>
            <button type="button" mat-button (click)="rows.reload()">إعادة المحاولة</button>
            <span class="spacer"></span>
          } @else {
            <span class="muted">عنصر غير متاح</span>
            <span class="spacer"></span>
          }
          @if (canDelete()) {
            <button
              type="button"
              mat-icon-button
              [attr.aria-label]="'حذف الرابط مع ' + (v.other ? ltr(v.other.ref) : 'عنصر غير متاح')"
              [matTooltip]="'حذف الرابط مع ' + (v.other ? ltr(v.other.ref) : 'عنصر غير متاح')"
              [disabled]="removingId() === v.relation.id"
              [attr.aria-busy]="removingId() === v.relation.id"
              (click)="remove(v)"
            >
              <app-icon name="trash" />
            </button>
          }
        </div>
      } @empty {
        @if (!rows.error() && !rows.isLoading()) {
          <span class="muted">لا توجد روابط.</span>
        }
      }

      @if (canCreate()) {
        <hr />
        <h3 class="add-title">إضافة رابط</h3>
        <div class="add">
          <mat-form-field>
            <mat-label>نوع الرابط</mat-label>
            <mat-select [id]="uid + '-rl-type'" [value]="relationTypeId()" (selectionChange)="relationTypeId.set($event.value)">
              <mat-option value="">— اختر —</mat-option>
              @for (t of activeTypes(); track t.id) {
                <mat-option [value]="t.id">{{ t.directed ? t.name + ' / ' + t.inverseName : t.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          @if (selectedType()?.directed) {
            <mat-form-field>
              <mat-label>الاتجاه</mat-label>
              <mat-select [id]="uid + '-rl-dir'" [value]="outgoing() ? 'out' : 'in'" (selectionChange)="outgoing.set($event.value === 'out')">
                <mat-option value="out">هذا العمل {{ selectedType()?.name }}…</mat-option>
                <mat-option value="in">هذا العمل {{ selectedType()?.inverseName }}…</mat-option>
              </mat-select>
            </mat-form-field>
          }
          <mat-form-field>
            <mat-label>العمل الآخر (ابحث بالمرجع أو العنوان)</mat-label>
            <input
              matInput
              [id]="uid + '-rl-target'"
              [matAutocomplete]="targetAuto"
              autocomplete="off"
              [attr.aria-describedby]="pairsHint() ? uid + '-rl-hint' : null"
              (input)="onQuery($event)"
            />
            <mat-autocomplete #targetAuto="matAutocomplete" [displayWith]="display" (optionSelected)="targetId.set($event.option.value)">
              @for (c of candidates(); track c.id) {
                <mat-option [value]="c.id" [disabled]="!pairAllowed(c)">
                  {{ ltr(c.ref) }} — {{ c.title }}{{ pairAllowed(c) ? '' : ' (نوع غير مسموح)' }}
                </mat-option>
              }
              @if (results.isLoading()) {
                <mat-option disabled value="__loading">جارٍ تحميل الأعمال…</mat-option>
              }
            </mat-autocomplete>
          </mat-form-field>
          <button type="button" mat-flat-button [disabled]="!relationTypeId() || !targetId() || busy()" [attr.aria-busy]="busy()" (click)="add()">
            {{ busy() ? 'جارٍ الإضافة…' : 'إضافة' }}
          </button>
        </div>
        @if (candidatesCapped(); as capped) {
          <p class="muted hint">{{ capped }}</p>
        }
        @if (pairsHint(); as hint) {
          <p [id]="uid + '-rl-hint'" class="muted hint">{{ hint }}</p>
        }
        @if (error(); as message) {
          <div class="alert alert--danger" role="alert">
            <app-icon class="alert__icon" name="alert" [size]="18" />
            <div class="alert__text">
              <strong>تعذّر إنشاء الرابط</strong>
              <div>{{ message }}</div>
            </div>
          </div>
        }
      }
    </div>
  `,
  styles: `
    .rel .label { min-inline-size: 110px; color: var(--c-emerald-800); }
    .add { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: var(--s-3); align-items: start; }
    .rel { flex-wrap: wrap; }
    .rel a { overflow-wrap: anywhere; min-inline-size: 0; }
    .add mat-form-field { min-inline-size: 0; max-inline-size: 100%; }
    @media (max-width: 768px) { .rel .spacer { display: none; } }
    @media (pointer: coarse), (max-width: 768px) { .rel a { display: inline-flex; align-items: center; min-block-size: 44px; } }
    hr { border: 0; border-top: 1px solid var(--c-border); inline-size: 100%; }
    .hint { margin: 0; font-size: var(--fs-sm); }
    .add-title { margin: 0; font-size: var(--fs-md); }
  `,
})
export class RelationsPanel {
  protected readonly uid = `relations${++nextId}`;
  private readonly auth = inject(AuthService);
  private readonly items = inject(WorkItemsApi);
  private readonly relationsApi = inject(RelationsApi);
  private readonly relationTypes = inject(RelationTypeLookup);
  private readonly itemTypes = inject(WorkItemTypeLookup);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly item = input.required<WorkItem>();
  readonly changed = output<void>();

  protected readonly relationTypeId = signal('');
  protected readonly outgoing = signal(true);
  protected readonly search = signal('');
  protected readonly ltr = ltr;
  protected readonly targetId = signal('');
  protected readonly busy = signal(false);
  protected readonly removingId = signal<string | null>(null);
  protected readonly error = signal('');

  private readonly canView = computed(() => this.auth.can('workitem.relations.view', this.item().projectId));
  protected readonly canCreate = computed(() => this.auth.can('workitem.relations.create', this.item().projectId));
  protected readonly canDelete = computed(() => this.auth.can('workitem.relations.delete', this.item().projectId));
  protected readonly activeTypes = computed(() => this.relationTypes.items().filter((t) => t.active));
  protected readonly selectedType = computed(() => this.relationTypes.get(this.relationTypeId()));

  /** «يسمح بالربط بين: مهمة ← خطأ …» when the selected relation type restricts type pairs. */
  protected readonly pairsHint = computed(() => {
    const pairs = this.selectedType()?.allowedPairs;
    if (!pairs?.length) return '';
    const name = (id: string): string => this.itemTypes.get(id)?.name ?? '—';
    return `يسمح هذا النوع بالربط بين: ${pairs.map((p) => `${name(p.sourceTypeId)} ← ${name(p.targetTypeId)}`).join('، ')}`;
  });

  protected readonly rows = rxResource<readonly RelationRow[], string | undefined>({
    params: () => (this.canView() ? this.item().id : undefined),
    stream: ({ params: id }) =>
      this.relationsApi.forWorkItem(id).pipe(
        switchMap((relations): Observable<readonly RelationRow[]> => {
          if (!relations.length) return of([]);
          return forkJoin(
            relations.map((relation) =>
              this.items.getById(relation.sourceId === id ? relation.targetId : relation.sourceId).pipe(
                map((other): RelationRow => ({ relation, other })),
                // 403/404: gone or not visible to this user. Anything else is transient and offers a retry.
                catchError((e: unknown) => {
                  const status = asApiError(e)?.status;
                  return of<RelationRow>({ relation, other: null, ...(status === 403 || status === 404 ? {} : { failed: true }) });
                }),
              ),
            ),
          );
        }),
      ),
    defaultValue: [],
  });

  protected readonly views = computed<readonly RelationLine[]>(() =>
    this.rows.value().map(({ relation, other, failed }) => {
      const type = this.relationTypes.get(relation.relationTypeId);
      const outgoing = relation.sourceId === this.item().id;
      const label = !type ? '—' : type.directed && !outgoing ? type.inverseName : type.name;
      return { relation, label, other, outgoing, failed };
    }),
  );

  private readonly results = rxResource({
    params: () => ({ projectId: this.item().projectId, search: this.search() }),
    stream: ({ params }) => this.items.list({ page: 1, pageSize: CANDIDATE_LIMIT, search: params.search, filters: { projectId: params.projectId } }),
  });
  /** Hint shown when more works match than the picker loads. */
  protected readonly candidatesCapped = computed(() => {
    const page = this.results.value();
    return page && page.total > page.items.length ? `يُعرض أول ${pluralAr(page.items.length, WORK_ITEM_COUNT)} فقط؛ اكتب في البحث لتضييق النتائج.` : '';
  });
  protected readonly candidates = computed(() => (this.results.value()?.items ?? []).filter((w) => w.id !== this.item().id && !w.archived));

  constructor() {
    // Drop a selection that is no longer among the options (e.g. after searching) or became an invalid pair.
    effect(() => {
      const id = this.targetId();
      const current = this.candidates().find((c) => c.id === id);
      if (id && (!current || !this.pairAllowed(current))) this.targetId.set('');
    });
  }

  /** Typing narrows the candidates and drops any earlier pick, which no longer matches the text. */
  protected onQuery(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.targetId.set('');
  }

  /** The text shown in the box once a work is picked. */
  protected readonly display = (id: string | null): string => {
    const c = this.candidates().find((w) => w.id === id);
    return c ? `${ltr(c.ref)} — ${c.title}` : '';
  };

  /** Whether the (source, target) type pair is allowed for the selected relation type and direction. */
  protected pairAllowed(candidate: WorkItem): boolean {
    const type = this.selectedType();
    if (!type) return true;
    const reverse = type.directed && !this.outgoing();
    const own = this.item().typeId;
    return reverse ? relationPairAllowed(type.allowedPairs, candidate.typeId, own) : relationPairAllowed(type.allowedPairs, own, candidate.typeId);
  }

  protected add(): void {
    const self = this.item();
    const other = this.candidates().find((c) => c.id === this.targetId());
    const type = this.selectedType();
    if (!other || !type) return;
    const reverse = type.directed && !this.outgoing();
    const source = reverse ? other : self;
    const target = reverse ? self : other;
    const payload: RelationCreate = { sourceId: source.id, targetId: target.id, relationTypeId: type.id, createdBy: this.auth.user()?.id ?? '', sourceVersion: source.version, targetVersion: target.version };
    this.busy.set(true);
    this.error.set('');
    this.relationsApi.create(payload).subscribe({
      next: () => {
        this.busy.set(false);
        this.targetId.set('');
        this.toast.success('تمت إضافة الرابط');
        this.rows.reload();
        this.changed.emit();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        const err = asApiError(e);
        this.error.set(err?.message ?? 'تعذّر إنشاء الرابط');
        if (err?.status === 409) {
          // A stale version on either end: reload so the next attempt uses fresh versions.
          this.results.reload();
          this.changed.emit();
        }
      },
    });
  }

  protected remove(view: RelationLine): void {
    const target = view.other ? ltr(view.other.ref) : 'عنصر غير متاح';
    this.confirm
      .confirm({ title: 'حذف الرابط', message: `حذف الرابط «${view.label}» مع ${target}؟`, confirmText: 'حذف', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        this.removingId.set(view.relation.id);
        this.relationsApi.remove(view.relation.id).subscribe({
          next: () => {
            this.removingId.set(null);
            this.toast.success('تم حذف الرابط');
            this.rows.reload();
            this.changed.emit();
          },
          // The failure itself is reported by the HTTP interceptor; refresh in case the link is already gone.
          error: () => {
            this.removingId.set(null);
            this.rows.reload();
          },
        });
      });
  }
}
