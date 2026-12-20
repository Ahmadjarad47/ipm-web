# IPM Web — Architecture

Angular 22 front end for the Internal Project Management system (SRS IPM-SRS-001 v1.1).
Arabic, RTL, standalone components, signals, zoneless, OnPush everywhere.

```
src/app/
  core/        app-wide singletons, no UI of features
    api/         BaseApiService<T,TCreate,TUpdate>  (generic REST client) + query serialisation
    state/       EntityListStore<T> (generic paged list state) · LookupStore<T> (cached id→entity)
    auth/        AuthService (session + can()), guards, *appCan directive, permission keys
    http/        interceptors: correlation id, bearer token, ApiError mapping
    layout/      Shell (sidebar + topbar + notifications), NAVIGATION
    notifications/ ToastService, NotificationStore
    models/      Entity, ListQuery<T>, PagedResult<T>, CreateDto<T>, UpdateDto<T>, ApiError
  domain/      models + typed API per aggregate (no UI)
    projects/ work-items/ workflow/ approvals/ users/ activity/
  shared/      reusable, feature-agnostic UI
    ui/          DataTable<T>, Paginator, Tabs<K>, DialogService + DialogShell + ConfirmService,
                 Badge, Avatar(Stack), KpiCard, PageHeader, EmptyState, Icon, DynamicFields, ToastHost
    domain-ui/   StatusBadge, TypeChip, PriorityBadge, ApprovalStatusBadge
    pipes/       appDate, relativeTime, userName, userNames
  features/    lazy-loaded screens; each folder owns its routes, pages, components, stores
  mock/        in-app backend (interceptor) enforcing the SRS rules — delete to use the real API
```

## Dependency rule

`features → shared → domain → core`. Never the other way. Features never import each other.
`mock/` is only referenced from `app.config.ts`.

## Generics

| Building block | How a feature uses it |
|---|---|
| `BaseApiService<T, TCreate, TUpdate>` | `class ProjectsApi extends BaseApiService<ProjectSummary, ProjectCreate, UpdateDto<Project>> { resource = 'projects' }` — gets `list/all/getById/create/update/remove`, adds `action()` calls for domain verbs. |
| `EntityListStore<T>` | `@Injectable() class ProjectListStore extends EntityListStore<ProjectSummary> { api = inject(ProjectsApi) }`, provided in the page's `providers`. Exposes `items/total/loading/error/query` signals and `setPage/setSort/setSearch/setFilter/reload`. |
| `LookupStore<T>` | Root singletons (`StatusLookup`, `UserLookup`, `WorkItemTypeLookup`…) with `items()`, `byId()`, `get(id)`. |
| `DataTable<T>` + `ColumnDef<T>` | Column keys are checked against `T`; custom cells via `ng-template` with `CellContext<T>`. |
| `DialogService.open<C, D, R>()` | Returns `DialogRef<R>`; component reads `inject(DIALOG_DATA)` and closes with `inject(DialogRef).close(result)`. |
| `Tabs<K>` | `[(active)]` typed by the key union. |

## Rules the UI follows (from the SRS)

- Permissions: `auth.can(key, projectId)` / `*appCan="'tasks.edit'; project: p.id"`. Hiding is UX only — the API re-checks (FR-AUTH-03).
- Never hard-code statuses, types, fields or colours: read them from lookups (FR-TYP-11, FR-WF-02).
- Status transitions, type changes, parent changes and approval decisions go through their dedicated API action, never a PATCH of the field.
- Every update sends `version` (optimistic concurrency). On 409 show the message and reload.
- Errors arrive as `ApiError` (`message`, `details` per field). The interceptor already toasts them; render `details` inline in forms.
- Dates are ISO in UTC; display with `appDate` (org time zone).
- RTL: use logical CSS (`inset-inline-start`, `margin-inline`, `text-align: start`). "Next" arrows point left.

## UX foundation (shared building blocks)

| Piece | Usage / contract |
|---|---|
| Angular Material | Every control is Material: `mat-flat-button` (primary), `mat-stroked-button`, `mat-button`, `mat-icon-button` (+ `aria-label` + `matTooltip`, `<app-icon>` inside; no icon font); `class="mat-danger"` / `"mat-gold"` variants; busy state via `[attr.aria-busy]`. Fields: `mat-form-field` (outline default) + `matInput` / `mat-select` / `mat-autocomplete`; dates `matDatepicker` with `isoToDate`/`dateToIso` (`shared/util/date-field.ts`) so models keep `YYYY-MM-DD`. Theme in `styles/_material.scss` maps `--mat-sys-*` onto the `--c-*` tokens, so dark mode needs nothing extra — never hard-code colours there. Specs that drive a `mat-select` must open its overlay panel (see `features/admin/shared/select-test.ts`). |
| `ToastService` + `ToastHost` | `toast.success/info/error(msg, { action?: { label, run }, ttl? })`. Default ttl 3.5 s (6 s with an action or error); timer pauses on hover/focus; shown one at a time in `MatSnackBar` (newer first, queued ones follow); errors use `role="alert"`. `toast.undoable('تم الحذف', () => undo())` shows a «تراجع» action. |
| `<app-skeleton variant="card\|detail\|chart\|table\|lines" [count]>` | Loading placeholder (`role="status"`, shimmer disabled under reduced motion). Use instead of bare spinners. |
| `<app-error-state title text [correlationId] (retry)>` | Inline failure panel with a retry button. Pair with `store.error()`. |
| `<app-empty-state title text actionLabel (action)>` | Optional convenience CTA; richer actions can still be projected. |
| `<app-data-table tableId="work-items" ...>` | `tableId` turns on persisted prefs (`localStorage ipm.table.<id>`): column chooser («الأعمدة»), density, page size (`(pageSizeChange)`; read the saved size with `loadTablePrefs(id).pageSize`). `ColumnDef`: `hidden`, `required`, `srHeader` (sr-only header for checkbox/action columns), `mobileLabel`, `hideOnMobile`. Below 640px rows become labelled cards. Extra toolbar controls: `<button toolbar>`. Default density comes from `PreferencesStore`. |
| `<app-help-tip [text]="HELP.progressRule">` | Focusable «?» popover; strings in `shared/help/help-texts.ts` (`HELP`). |
| `RouteCrumbs` | Breadcrumb contract: a route declares `data: { crumbs: [{ label, link? }, ...] }` (the FULL trail; deepest route wins). The shell renders it under the topbar unless the page's `<app-page-header [crumbs]>` shows its own. Dynamic names: `inject(RouteCrumbs).set([...])`. |
| `RecentItems` | Detail pages call `recent.add({ kind, id, title, code?, link, typeId? })` after loading; the command palette lists the last 5 under «الأخيرة». |
| `Shortcuts` | `?` cheat sheet, `g` then `d/p/w/a`, `c` new work item; ignored in inputs, contenteditable and open dialogs. Palette: Ctrl/⌘+K or `/`. |
| `PreferencesStore` / `ThemeService` | Client-side per-user prefs (`ipm.prefs.<userId>`): landing page, density, date format, notification toggles (UI only), theme. `data-theme` on `<html>`; dark tokens in `styles/_tokens.scss` (check with `node docs/contrast-check.mjs`). Use `--c-primary` / `--c-danger-solid` / `--c-on-gold` / `--c-ink-*` for solid fills that carry fixed-colour text, never `--c-emerald-700` (it is light in dark mode). |
| `OfflineBanner`, `AppErrorHandler`, error pages | Offline strip in the shell; uncaught errors show a generic toast with a copyable incident id (no stack/server details); router failures redirect to `/error` or `/offline`; `/forbidden`, 404 pages. |
| Deep-link contracts | `/work-items?create=true`, `/projects?create=true` (opens the create dialog), `/profile#preferences`, `/notifications` (placeholder page). |

Deployment, backup/restore, CSP and browser support: `docs/DEPLOYMENT.md`. Accessibility checklist and axe procedure: `docs/ACCESSIBILITY.md`.

## Running

```bash
npm start          # http://localhost:4200 — demo accounts on the login screen
npm run build
```

Set `useMockBackend: false` in `src/environments/environment.ts` and point `apiBaseUrl` at the ASP.NET Core API to run against the real server.

## Git integration (SRS §3.6, §7.2)

| Piece | Where |
|---|---|
| Webhook endpoint `POST /api/v1/webhooks/{provider}/{repoId}` — public, authenticated by signature | `mock/server/handlers/git.handlers.ts` |
| Signature: Gitea `X-Gitea-Signature` / GitHub `X-Hub-Signature-256` = HMAC-SHA256 of the raw body, constant-time compare; GitLab `X-Gitlab-Token` | `verify()` |
| Idempotency: a delivery id is processed once; repeats are logged as `duplicate` (FR-GIT-05, AT-09) | `receive()` |
| Auto-linking: `<PROJECT>-<n>` in commit message, branch name or PR title, only refs of the repository's project, any work item type (FR-GIT-03/11, AT-10) | `detectRefs()` |
| Manual link / unlink a commit or PR to a work item (audited) | `git-events/:id/link|unlink` |
| Delivery log + redelivery of failed payloads (FR-GIT-05/06) | `git/deliveries` |
| Merging a PR never completes or approves a work item (FR-GIT-08) | `processPayload()` |
| Demo simulator: signs a payload with the repo secret and posts it through the real path | `git/simulate` (mock only) |

Secrets (access token, webhook secret) are write-only: accepted on connect, kept server-side, never returned or logged (NFR-04).
Suggested branch per work item: `feature/ERP-104`, `bugfix/ERP-105` (`domain/git/git.models.ts`).

Provider differences live in `domain/git/git-connector.ts` (one `GitConnector` per provider + registry); the per-project ref regex is validated by `domain/git/ref-pattern.ts` (one capture group, no catastrophic patterns, must recognise the project's own refs).
Manual sync (`projects/:id/git-sync`) ingests commits missed by webhooks through the same `processPayload` path and always audits `git.synced`; `rotate-secret` returns the new secret once; deliveries with `X-Delivery-Timestamp` older than 5 minutes are rejected (replay protection).

## Approvals engine (mock: `mock/server/approvals/engine.ts`)

Templates carry a `rule` (types, projects, priorities, actions, conditions, priority); `matchTemplate()` picks the governing template, `requireApproval()` gates protected transitions (single use, protected-field snapshot must still match), and `sensitive.change` requests apply their `proposedChanges` atomically on the final approval. Stage approvers can be a user, a role or a position (`project_owner`, `direct_manager`, `project_manager`) and include active delegates (`delegations`).

## OpenProject parity, phase 1 (backend module 14)

| Feature | Where |
|---|---|
| Sub-projects: `parentId`/`parentName`/`children`/`childCount`, `PUT projects/{id}/parent`; list drawn as a tree (`arrangeTree`, children loaded with `GET projects?parentId=`) | `domain/projects/project.api.ts` (`toProject`), `features/projects/project-tree.ts`, parent picker in `project-form` |
| Project fields: organisation-wide definitions + sections (`GET/POST/PUT project-fields`, `project-field-sections`), values in `project.fields`, saved whole with `PUT projects/{id}/fields` | `domain/projects/project-fields.*`, card `project-detail/project-info-card.ts`, admin `/admin/project-fields` |
| Project health («حالة السير»): `PUT projects/{id}/health`, independent of the lifecycle status | `shared/domain-ui/project-health.ts`, `project-detail/project-health-card.ts` |
| Versions (`versions.manage`): `projects/{id}/versions`, `versions/{id}` | `domain/projects/version.*`, tab `project-detail/tabs/project-versions-tab.ts`, filter `versionId` on the work item list |
| Work item planning: accountable, version, hours, progress, parent `totals`; one `PUT work-items/{id}/planning`. Progress is read-only when settings `progressMode` is `status` (percent per work-item status) | `domain/work-items/work-item.api.ts` (`toWorkItem`), `features/work-items/planning-*.ts` |
| Watchers: `POST/DELETE work-items/{id}/watch`, `GET/PUT work-items/{id}/watchers`; filter `watchedByMe`; notification kind `work-item.commented` | `features/work-items/watchers-dialog.ts` |
| Work item attachments: `GET/POST work-items/{id}/attachments` (multipart `files` ×1–10 + `description`), `GET …/{aid}` (`?inline=true` for images), `DELETE …/{aid}`; videos are fetched as a blob and played in the page | `features/work-items/work-item-attachments.ts` |

## OpenProject parity, phase 2 (backend module 15)

| Feature | Where |
|---|---|
| Time logging («تسجيل الوقت»): permissions `time.log` / `time.view` / `time.manage`; `GET/POST work-items/{id}/time-entries`, `PUT/DELETE time-entries/{id}` (If-Match), `GET time-entries` (paged + `totalHours`); `spentHours` and `totals.spentHours` on the work item | `domain/time/*`, tab `features/work-items/work-item-time.ts` + `time-entry-dialog.ts`, project tab `project-detail/tabs/project-time-tab.ts` |
| Activity kinds («أنواع النشاط», `settings.manage`): `GET/POST/PUT time-activities`, deactivated never deleted, one default | `TimeActivityStore`, admin `/admin/time-activities` |
| Imported OpenProject history (read-only): `GET work-items/{id}/openproject-history`, `GET projects/{id}/openproject-history`, newest first; field keys mapped to Arabic, `cf:<label>` custom fields, long texts collapsed; hidden when empty | `domain/activity/openproject-history.ts`, `shared/domain-ui/openproject-history.ts` (history / activity tabs) |
| Comment reactions: `reactions` on each comment, `PUT/DELETE comments/{id}/reactions/{emoji}`; toggled at once, reloaded on failure | `domain/activity/reactions.ts`, `shared/domain-ui/comment-reactions.ts` in `CommentsPanel` |
| Member departments and extra roles: `project.departments`, `PUT projects/{id}/departments` (full list); members carry `extraRoleIds` (sent back) and `viaDepartmentId` (read-only, never sent) | `project.api.ts` (`toMember`, `toMemberWrite`, `setDepartments`), `project-detail/tabs/project-members-tab.ts`, `member-roles.ts` |
| Role rules on transitions: `transition.rules: [{ roleId, when }]` (`always` / `author` / `assignee`) (empty = open); the work item detail offers only `allowedToStatusIds` when the server sends it, else the old client checks | `workflow.models.ts` (`allowedTransitions`, `transitionRuleProblems`), `admin/workflows/transition-rule-dialog.ts` |

## OpenProject parity, phase 3 (backend module 16)

| Feature | Where |
|---|---|
| Meetings («الاجتماعات», `meetings.view` / `meetings.manage`; invited members always see theirs): `GET meetings?projectId&state&from&to` (paged, nearest first; `from`/`to` sent as org-zone days), `GET meetings/{id}`, `POST projects/{id}/meetings`, `PUT meetings/{id}`, `PUT …/participants` (full list), `POST …/close` / `…/reopen`, `DELETE`, agenda `POST/PUT/DELETE …/agenda-items[/{itemId}]` and `PUT …/agenda-items/order`; every write sends the meeting version as If-Match and reads the meeting back when the answer is not one. Start time typed in the org zone (`orgWallTimeToIso`). A closed meeting keeps only outcomes and attendance editable (R5, `meetingRights`) | `domain/meetings/*`, project tab `project-detail/tabs/project-meetings-tab.ts`, page `/meetings/:id` (`features/meetings/*`) |
| Documents («المستندات», `documents.view` / `documents.manage`): `GET/POST projects/{id}/documents`, `GET/PUT/DELETE documents/{id}` (If-Match, soft delete), files `POST/GET/DELETE documents/{id}/attachments[/{aid}]` (`sizeBytes` → `size`). The file list is the shared `FileAttachments` (work-item files use it too, through a `FileSource`) | `domain/documents/*`, project tab `project-documents-tab.ts`, page `/documents/:id`, `shared/domain-ui/file-attachments.ts` |
| Document types (`settings.manage`): `GET/POST/PUT document-types`, deactivated never deleted, one default | `DocumentTypeStore`, admin `/admin/document-types`; both kinds screens are `admin/shared/kinds-admin.ts` |
| Saved views on the server: `GET views?projectId`, `POST views`, `PUT/DELETE views/{id}` (If-Match); `state` is the `ViewState` JSON. Private views are saved without a project; public ones (`views.publish`) for the project the list is filtered to, or for everyone. Others' public views are read-only unless `canEdit`. The browser views (`ipm.views.<userId>`) move to the server once as private views, skipping names I already have; the default view stays in the browser and follows the moved copy | `domain/views/*`, `features/work-items/saved-views.ts` (migration), `views-menu.ts` |
| Favorite projects: `isFavorite` on projects, `PUT/DELETE projects/{id}/favorite`, list filter `favorite=true` (`?fav=1`); starred projects first when no sort is chosen, and in the work filter's project list | `shared/domain-ui/favorite-star.ts`, `projects-page`, project page header, `favoritesFirst` |
| A user project field grants a project role: `grantsRoleId` on the field definition (project-scope roles only) | `admin/project-fields/field-dialogs.ts` |
| Notifications `work-item.accountable`, `work-item.watched`, `meeting.invited` (opens `/meetings/{id}`, `notificationLink`) | `features/notifications/notification-kind.ts` |
| Working days: `workingDays` (ISO 1 Monday … 7 Sunday, at least one) in the settings; `durationDays` on work items shown as «المدة» | `settings.models.ts` (`workingDaysProblem`), settings page, `workingDurationText` on the work item detail |
| New permission keys `meetings.view`, `meetings.manage`, `documents.view`, `documents.manage` (group «الاجتماعات والمستندات») and `views.publish` (work items group) | `core/auth/permissions.ts`, `permission-labels.ts` |

The in-app mock server listed at the top of this file was removed (commit 450b551); every screen talks to the real API.
