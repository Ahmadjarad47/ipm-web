export type NotificationTone = 'success' | 'info' | 'gold' | 'warning' | 'neutral';

export interface NotificationVisual {
  readonly icon: string;
  readonly tone: NotificationTone;
}

const VISUALS: Readonly<Record<string, NotificationVisual>> = {
  'work-item.assigned': { icon: 'task', tone: 'success' },
  'work-item.unassigned': { icon: 'user', tone: 'neutral' },
  'work-item.accountable': { icon: 'user-check', tone: 'gold' },
  'work-item.watched': { icon: 'eye', tone: 'info' },
  'work-item.status-changed': { icon: 'refresh', tone: 'info' },
  'project.member-added': { icon: 'users', tone: 'success' },
  'project.member-removed': { icon: 'users', tone: 'neutral' },
  'project.status-changed': { icon: 'folder', tone: 'info' },
  'comment.mentioned': { icon: 'comment', tone: 'gold' },
  'work-item.commented': { icon: 'comment', tone: 'info' },
  'approval.requested': { icon: 'approval', tone: 'gold' },
  'approval.decided': { icon: 'check', tone: 'success' },
  'approval.superseded': { icon: 'alert', tone: 'warning' },
  'approval.reminded': { icon: 'alert', tone: 'warning' },
  'approval.delegated': { icon: 'users', tone: 'gold' },
  'git.pr-merged': { icon: 'git', tone: 'neutral' },
  'meeting.invited': { icon: 'calendar', tone: 'success' },
};

/** What each kind is about, for the icon's accessible name and tooltip. */
export const NOTIFICATION_KIND_LABELS: Readonly<Record<string, string>> = {
  'work-item.assigned': 'تكليف بعمل',
  'work-item.unassigned': 'إنهاء تكليف',
  'work-item.accountable': 'أصبحت المسؤول عن عمل',
  'work-item.watched': 'عمل تتابعه',
  'work-item.status-changed': 'تغيّرت حالة عمل',
  'project.member-added': 'أُضفت إلى مشروع',
  'project.member-removed': 'أُزلت من مشروع',
  'project.status-changed': 'تغيّرت حالة مشروع',
  'comment.mentioned': 'إشارة إليك',
  'work-item.commented': 'تعليق على عمل',
  'approval.requested': 'طلب موافقة',
  'approval.decided': 'قرار موافقة',
  'approval.superseded': 'أُبطل طلب موافقة',
  'approval.reminded': 'تذكير بموافقة',
  'approval.delegated': 'تفويض موافقة',
  'git.pr-merged': 'دمج طلب دمج',
  'meeting.invited': 'دعوة إلى اجتماع',
};

const FALLBACK: NotificationVisual = { icon: 'bell', tone: 'neutral' };

/** Icon and colour tone of a notification, from the server's `kind` key (unknown kinds fall back to a bell). */
export const notificationVisual = (kind: string | undefined): NotificationVisual => (kind ? VISUALS[kind] : undefined) ?? FALLBACK;

/** The label of a kind; unknown kinds get the generic «إشعار». */
export const notificationKindLabel = (kind: string | undefined): string => (kind ? NOTIFICATION_KIND_LABELS[kind] : undefined) ?? 'إشعار';

const MEETING_ID = /\/meetings\/([^/?#]+)/;

/**
 * Where a notification leads. A meeting invitation opens the meeting page (`/meetings/{id}`) whatever shape of link the server
 * built (e.g. `/projects/{p}/meetings/{m}`); every other link is used as it is.
 */
export function notificationLink(n: { readonly kind?: string; readonly link: string }): string {
  if (n.kind === 'meeting.invited') {
    const id = MEETING_ID.exec(n.link ?? '')?.[1];
    if (id) return `/meetings/${id}`;
  }
  return n.link;
}
