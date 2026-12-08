import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { FriendsService, SharingSetting } from '../../../Services/friends.service';

/** What the boxes need of a friendship; FriendshipItem has it, and the user page (#144) builds it */
export interface FriendSharing {
  id: number;
  friendUserName: string;
  iSharePhysicalLibrary: boolean;
  iShareEbooks: boolean;
  friendSharesPhysicalLibrary: boolean;
  friendSharesEbooks: boolean;
}

// The sharing with one friend (#84), on the Friends page's open card and on the user page (#144):
// "You share" with my two switches, "{name} shares" read only with Browse, and a refused change.
// After a switch is saved or refused it emits changed, so the page reloads what the server has.
@Component({
  selector: 'app-friend-sharing',
  standalone: true,
  templateUrl: './friend-sharing.component.html',
  styleUrls: ['./friend-sharing.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [NgTemplateOutlet, RouterLink],
})
export class FriendSharingComponent {
  private friendsService = inject(FriendsService);

  readonly friend = input.required<FriendSharing>();
  readonly changed = output<void>();

  // The switch waiting for the server, so it can't be clicked twice
  busySwitch: SharingSetting | null = null;

  // The last refused change, shown under the boxes until the next change
  error: string | null = null;

  // Turns one of my sharing settings for this friend on or off; the page then reloads so the
  // switches and the "7 of 10" counts show what the server has
  setSharing(setting: SharingSetting, input: HTMLInputElement): void {
    const on = input.checked;
    this.busySwitch = setting;
    this.error = null;
    this.friendsService.setSharing(this.friend().id, setting, on).subscribe({
      next: () => this.afterChange(),
      error: (err: HttpErrorResponse) => {
        // The reloaded value is the same as before, so Angular won't move the switch back itself
        input.checked = !on;
        // Over the limit, the API's message names it ("…with 10 friends, which is the limit…")
        this.error = err.error?.errorMessages?.[0] ?? "Couldn't change that setting. Please try again.";
        this.afterChange();
      },
    });
  }

  private afterChange(): void {
    this.busySwitch = null;
    this.changed.emit();
  }
}
