import { describe, expect, it } from 'vitest';
import { CommentReaction, REACTION_EMOJI, REACTION_KEYS, reactionTooltip, toggleReaction, visibleReactions } from './reactions';

const r = (emoji: string, userIds: string[], mine: boolean): CommentReaction => ({ emoji, count: userIds.length, userIds, mine });

describe('comment reactions', () => {
  it('knows an emoji for every allowed key', () => {
    expect(REACTION_KEYS).toHaveLength(8);
    for (const key of REACTION_KEYS) expect(REACTION_EMOJI[key]).toBeTruthy();
  });

  it('adds the caller to a new or existing reaction', () => {
    expect(toggleReaction([], 'heart', 'me')).toEqual([r('heart', ['me'], true)]);
    expect(toggleReaction([r('heart', ['u1'], false)], 'heart', 'me')).toEqual([r('heart', ['u1', 'me'], true)]);
  });

  it('removes the caller, and the chip when nobody is left', () => {
    expect(toggleReaction([r('heart', ['u1', 'me'], true)], 'heart', 'me')).toEqual([r('heart', ['u1'], false)]);
    expect(toggleReaction([r('heart', ['me'], true), r('eyes', ['u1'], false)], 'heart', 'me')).toEqual([r('eyes', ['u1'], false)]);
  });

  it('shows known emoji only, in the picker order, never at zero', () => {
    const list = [r('rocket', ['u1'], false), r('thumbs_up', ['u2'], false), r('unknown', ['u3'], false), { emoji: 'heart', count: 0, userIds: [], mine: false }];
    expect(visibleReactions(list).map((x) => x.emoji)).toEqual(['thumbs_up', 'rocket']);
    expect(visibleReactions(undefined)).toEqual([]);
  });

  it('names who reacted when the names are known', () => {
    const names: Record<string, string> = { u1: 'سارة', u2: 'خالد' };
    expect(reactionTooltip(r('thumbs_up', ['u1', 'u2'], false), (id) => names[id])).toBe('إعجاب: سارة، خالد');
    expect(reactionTooltip({ emoji: 'heart', count: 3, userIds: ['u1', 'x'], mine: false }, (id) => names[id] ?? '—')).toBe('قلب: سارة و2 آخرون');
    expect(reactionTooltip(r('eyes', ['x'], false), () => undefined)).toBe('متابعة: 1');
  });
});
