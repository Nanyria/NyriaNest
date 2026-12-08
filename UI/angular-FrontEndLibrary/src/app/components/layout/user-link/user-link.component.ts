import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { hasUserPage } from '../../../Helpers/deleted-users';

// A member's user name as a link to their page (#144), e.g. on Requests, Loans and My owned books.
// A deleted account ("Deleted user") has no page, so it stays plain text, as does an empty name.
// Looks like the text around it until hovered (nn-name-link in the theme).
@Component({
  selector: 'app-user-link',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `@if (linkable()) {<a class="nn-name-link" [routerLink]="['/users', userName()]">{{ userName() }}</a>} @else {{{ userName() }}}`,
})
export class UserLinkComponent {
  readonly userName = input.required<string>();

  readonly linkable = computed(() => hasUserPage(this.userName()));
}
