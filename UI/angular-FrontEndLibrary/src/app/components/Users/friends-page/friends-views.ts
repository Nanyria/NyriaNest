import { Router } from '@angular/router';

// The cards on the Friends page's tabs, each in the URL, and the names they go by in the
// filter chip, the breadcrumb and the title (#214)

/** The Friends tab's cards (?show=): who shares with me, and who I share my e-books or books with */
export type FriendShow = 'shares-with-me' | 'my-ebooks' | 'my-physical';

export const SHOW_LABELS: Record<FriendShow, string> = {
  'shares-with-me': 'Shares with me',
  'my-ebooks': 'E-books I share',
  'my-physical': 'Books I share',
};

export function toFriendShow(value: string | null): FriendShow | null {
  return value === 'shares-with-me' || value === 'my-ebooks' || value === 'my-physical' ? value : null;
}

/** The Requests tab's cards (?view=): All (no param), Received, Sent */
export type RequestView = 'received' | 'sent';

export const REQUEST_VIEW_LABELS: Record<RequestView, string> = {
  received: 'Received',
  sent: 'Sent',
};

export function toRequestView(value: string | null): RequestView | null {
  return value === 'received' || value === 'sent' ? value : null;
}

/** One step of the breadcrumb after "Home / Friends": a link while it isn't the last */
export interface Crumb {
  label: string;
  route: string | null;
}

// The breadcrumb's steps after "Home / Friends", the last one being the title, as on My
// books: "All friends" or the card that's on ("E-books I share"); "Requests", then the
// card that's on ("Requests / Received"). The Friends tab has the section's name, so it
// isn't a step of its own.
export function friendsCrumbs(router: Router): Crumb[] {
  const tree = router.parseUrl(router.url);
  const path = router.url.split(/[?#]/)[0];
  if (path.startsWith('/friends/requests')) {
    const view = toRequestView(tree.queryParamMap.get('view'));
    return view
      ? [{ label: 'Requests', route: '/friends/requests' }, { label: REQUEST_VIEW_LABELS[view], route: null }]
      : [{ label: 'Requests', route: null }];
  }
  const show = toFriendShow(tree.queryParamMap.get('show'));
  return [{ label: show ? SHOW_LABELS[show] : 'All friends', route: null }];
}
