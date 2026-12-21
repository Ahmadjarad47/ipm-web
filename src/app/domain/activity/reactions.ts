/** The reactions a comment accepts (server rule R8, the same set as OpenProject). */
export const REACTION_KEYS = ['thumbs_up', 'thumbs_down', 'heart', 'laugh', 'hooray', 'confused', 'rocket', 'eyes'] as const;

export type ReactionKey = (typeof REACTION_KEYS)[number];

export const REACTION_EMOJI: Readonly<Record<ReactionKey, string>> = {
  thumbs_up: '👍',
  thumbs_down: '👎',
  heart: '❤️',
  laugh: '😄',
  hooray: '🎉',
  confused: '😕',
  rocket: '🚀',
  eyes: '👀',
};

export const REACTION_LABELS: Readonly<Record<ReactionKey, string>> = {
  thumbs_up: 'إعجاب',
  thumbs_down: 'عدم إعجاب',
  heart: 'قلب',
  laugh: 'ضحك',
  hooray: 'احتفال',
  confused: 'حيرة',
  rocket: 'صاروخ',
  eyes: 'متابعة',
};

/** One emoji on a comment: how many reacted with it, who, and whether the caller is one of them. */
export interface CommentReaction {
  readonly emoji: string;
  readonly count: number;
  readonly userIds: readonly string[];
  readonly mine: boolean;
}

export function isReactionKey(value: string): value is ReactionKey {
  return (REACTION_KEYS as readonly string[]).includes(value);
}

/** The reactions to show: known emoji only, none at zero, in the fixed order of the picker. */
export function visibleReactions(reactions: readonly CommentReaction[] | null | undefined): readonly CommentReaction[] {
  const order = (e: string) => REACTION_KEYS.indexOf(e as ReactionKey);
  return (reactions ?? []).filter((r) => isReactionKey(r.emoji) && r.count > 0).sort((a, b) => order(a.emoji) - order(b.emoji));
}

/**
 * The reactions after the caller toggles `emoji` (what the screen shows while the request runs): adds the caller when they had not
 * reacted with it, removes them when they had. Adding the same emoji twice is one reaction (R7).
 */
export function toggleReaction(reactions: readonly CommentReaction[], emoji: string, me: string): readonly CommentReaction[] {
  const current = reactions.find((r) => r.emoji === emoji);
  if (!current) return [...reactions, { emoji, count: 1, userIds: [me], mine: true }];
  const next: CommentReaction = current.mine
    ? { emoji, count: Math.max(0, current.count - 1), userIds: current.userIds.filter((id) => id !== me), mine: false }
    : { emoji, count: current.count + 1, userIds: current.userIds.includes(me) ? current.userIds : [...current.userIds, me], mine: true };
  return next.count === 0 ? reactions.filter((r) => r.emoji !== emoji) : reactions.map((r) => (r.emoji === emoji ? next : r));
}

/** Tooltip of a reaction chip: the names that can be resolved, then how many others. */
export function reactionTooltip(reaction: CommentReaction, nameOf: (id: string) => string | null | undefined): string {
  const names = reaction.userIds.map((id) => nameOf(id)).filter((n): n is string => !!n && n !== '—');
  const label = isReactionKey(reaction.emoji) ? REACTION_LABELS[reaction.emoji] : reaction.emoji;
  if (!names.length) return `${label}: ${reaction.count}`;
  const others = reaction.count - names.length;
  return `${label}: ${names.join('، ')}${others > 0 ? ` و${others} آخرون` : ''}`;
}
