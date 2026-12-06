import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FriendshipItem } from '../../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../../Helpers/profile-pictures';
import { FriendsStore, RequestRow, onAvatarError } from '../friends.store';

// The Friends page's Requests tab (/friends/requests): received requests first (they need
// an answer), then the ones I sent; all of them, two per row. The data and the answers
// are the Friends frame's FriendsStore, shared with the header's search.
@Component({
  selector: 'app-friend-requests',
  standalone: true,
  templateUrl: './friend-requests.component.html',
  styleUrls: ['./friend-requests.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DatePipe],
})
export class FriendRequestsComponent {
  private store = inject(FriendsStore);
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;

  get requestRows(): RequestRow[] {
    return this.store.requestRows();
  }

  get busyRequest(): number | null {
    return this.store.busyRequest();
  }

  accept(request: FriendshipItem): void {
    this.store.accept(request);
  }

  decline(request: FriendshipItem): void {
    this.store.decline(request);
  }

  cancel(request: FriendshipItem): void {
    this.store.cancel(request);
  }
}
