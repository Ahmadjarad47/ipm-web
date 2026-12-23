import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { CommentReaction, REACTION_EMOJI, REACTION_KEYS, REACTION_LABELS, ReactionKey, reactionTooltip, visibleReactions } from '@domain/activity/reactions';
import { UserLookup } from '@domain/users/user.api';
import { Icon } from '@shared/ui/icon/icon';

/** Reaction chips under a comment (click toggles the caller's own) and the «+» picker. Read-only without `canReact`. */
@Component({
  selector: 'app-comment-reactions',
  imports: [MatButtonModule, MatMenuModule, MatTooltip, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (chips().length || canReact()) {
      <div class="reactions" role="group" aria-label="التفاعلات">
        @for (r of chips(); track r.emoji) {
          <button type="button" class="chip" [class.mine]="r.mine" [disabled]="!canReact() || busy()" [attr.aria-pressed]="r.mine"
            [matTooltip]="tooltip(r)" [attr.aria-label]="tooltip(r) + (r.mine ? ' (تفاعلك، اضغط للإزالة)' : '')" (click)="toggled.emit(r.emoji)">
            <span class="emoji" aria-hidden="true">{{ emoji(r.emoji) }}</span>
            <span class="count">{{ r.count }}</span>
          </button>
        }
        @if (canReact()) {
          <button type="button" class="chip add" [matMenuTriggerFor]="picker" [disabled]="busy()" aria-label="إضافة تفاعل" matTooltip="إضافة تفاعل">
            <app-icon name="plus" size="sm" />
            <span aria-hidden="true">🙂</span>
          </button>
          <mat-menu #picker="matMenu" class="reaction-picker">
            <div class="grid" role="group" aria-label="اختر تفاعلًا">
              @for (k of keys; track k) {
                <button type="button" mat-menu-item class="pick" [class.mine]="mineSet().has(k)" [attr.aria-label]="labels[k]" (click)="toggled.emit(k)">
                  <span aria-hidden="true">{{ emojiMap[k] }}</span>
                </button>
              }
            </div>
          </mat-menu>
        }
      </div>
    }
  `,
  styles: `
    .reactions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1); margin-block-start: var(--s-2); }
    .chip {
      display: inline-flex; align-items: center; gap: 4px; block-size: 24px; padding-inline: var(--s-2);
      border: 1px solid var(--c-border); border-radius: var(--r-pill); background: var(--c-surface); color: var(--c-text);
      font: inherit; font-size: var(--fs-sm); line-height: 1; cursor: pointer;
    }
    .chip:hover:not(:disabled) { background: var(--c-surface-2); }
    .chip:focus-visible { outline: none; box-shadow: var(--focus-ring); }
    .chip:disabled { cursor: default; opacity: 1; }
    .chip.mine { border-color: var(--c-primary); background: var(--menu-active); color: var(--menu-active-text); font-weight: 700; }
    .chip.add { color: var(--c-text-2); }
    .count { font-variant-numeric: tabular-nums; }
    .grid { display: grid; grid-template-columns: repeat(4, 44px); gap: 2px; padding: 2px var(--s-1); }
    .pick { min-block-size: 40px; padding: 0; justify-content: center; font-size: 1.2rem; }
    .pick.mine { background: var(--c-emerald-50); }
    @media (pointer: coarse) { .chip { block-size: 36px; } }
  `,
})
export class CommentReactions {
  private readonly users = inject(UserLookup);

  readonly reactions = input.required<readonly CommentReaction[]>();
  readonly canReact = input(false);
  /** A toggle of this comment is still on its way to the server. */
  readonly busy = input(false);
  /** The emoji key the caller toggled (added if not theirs yet, removed if it was). */
  readonly toggled = output<string>();

  protected readonly keys = REACTION_KEYS;
  protected readonly emojiMap = REACTION_EMOJI;
  protected readonly labels = REACTION_LABELS;
  protected readonly chips = computed(() => visibleReactions(this.reactions()));
  protected readonly mineSet = computed(() => new Set(this.reactions().filter((r) => r.mine).map((r) => r.emoji)));

  protected emoji(key: string): string {
    return REACTION_EMOJI[key as ReactionKey] ?? key;
  }

  protected tooltip(r: CommentReaction): string {
    return reactionTooltip(r, (id) => this.users.get(id)?.name);
  }
}
