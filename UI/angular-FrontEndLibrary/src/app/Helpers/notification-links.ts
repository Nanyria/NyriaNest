import { NotificationType } from './Enums/enum';
import { NotificationItem } from '../Models/interfaces';
import { hasUserPage } from './deleted-users';

export interface NotificationLink {
  route: string;
  queryParams?: Record<string, string>;
  label: string;
}

// Friends' notifications are about a person, not a book: they never have a bookId
const ABOUT_A_PERSON = new Set<NotificationType>([
  NotificationType.FriendRequestReceived,
  NotificationType.FriendRequestAccepted,
  NotificationType.SharingEnded,
]);

// Where a notification leads when clicked. null = nowhere to go (the notification is only read).
// A notification about a book whose book is gone (deleted: bookId is cleared, #91) leads nowhere
// either (#155): every page it would open has lost the book with it.
export function notificationLink(item: Pick<NotificationItem, 'type' | 'bookId' | 'relatedUserName'>): NotificationLink | null {
  if (item.bookId == null && !ABOUT_A_PERSON.has(item.type)) return null;
  // A friend request (#144) opens the person's page. Without a name (older notifications) or for
  // a deleted account ("Deleted user"), it opens Friends as before.
  if ((item.type === NotificationType.FriendRequestReceived || item.type === NotificationType.FriendRequestAccepted)
      && hasUserPage(item.relatedUserName)) {
    return { route: '/users/' + item.relatedUserName, label: `Open ${item.relatedUserName}'s page` };
  }
  return linkForType(item.type);
}

// By type: NotificationItem has no link of its own. Add types here as their pages exist.
function linkForType(type: NotificationType): NotificationLink | null {
  switch (type) {
    case NotificationType.FriendRequestReceived:
    case NotificationType.FriendRequestAccepted:
    case NotificationType.SharingEnded:
      return { route: '/friends', label: 'Open Friends' };

    // The owner (#85): a friend asks, the queue opens again, or a reminder. Answered on the
    // Requests page (#153), as is a request for more time (#149).
    case NotificationType.LoanRequested:
    case NotificationType.LoanExtensionRequested:
      return { route: '/my/requests', queryParams: { view: 'received' }, label: 'Answer requests' };
    // The owner: a friend says it's back, or a reminder to confirm
    case NotificationType.ReturnMarked:
      return { route: '/my/owned-books', queryParams: { show: 'returns' }, label: 'Confirm return' };
    // The owner: an admin lent, returned, took down, restored or edited a book, or cancelled a request
    case NotificationType.BookLoanChangedByAdmin:
    case NotificationType.BookStatusChangedByAdmin:
    case NotificationType.BookEditedByAdmin:
    // The owner: a lent book is past its due date (#133)
    case NotificationType.LoanOverdue:
    // The owner: the friend who had the book deleted their account, so the loan ended (#90)
    case NotificationType.LoanEndedAccountDeleted:
      return { route: '/my/owned-books', label: 'Open Owned books' };

    // The friend: the owner lent them the book
    case NotificationType.LoanRequestAccepted:
    // The friend: the due date is near, or the owner changed it (#133)
    case NotificationType.ReturnReminderDue:
    case NotificationType.LoanDueDateChanged:
    // The friend: the owner answered their extension request (#149)
    case NotificationType.LoanExtensionAnswered:
      return { route: '/my/loans', label: 'Open Loans' };
    // The friend: their request is still open: lent to someone else, or the book is back
    // and the owner chooses (#85 10j)
    case NotificationType.LoanRequestQueued:
    case NotificationType.ReservationAvailable:
      return { route: '/my/requests', label: 'Open Requests' };
    // The friend: their request is finished: declined, expired or cancelled by an admin.
    // Before 10j a request lent to someone else was this type too; those old ones open History.
    case NotificationType.LoanRequestAnswered:
      return { route: '/my/requests', queryParams: { view: 'history' }, label: 'Open request history' };
    // The friend: the owner confirmed the return
    case NotificationType.ReturnConfirmed:
      return { route: '/my/loans', queryParams: { view: 'history' }, label: 'Open loan history' };

    // The author: an admin removed their review or its rating, with a reason (#50). The message
    // says it all, and there's no page of one's own reviews to open.
    case NotificationType.ReviewRemovedByAdmin:
      return null;

    default:
      return null;
  }
}

// The message split around the first time it names the related person (#144), so the page can
// make that name a link. null = nobody to link (no related person, a deleted account, or the
// name isn't in the text): show the message as it is.
export interface MessageParts { before: string; name: string; after: string; }

export function messageParts(item: Pick<NotificationItem, 'message' | 'relatedUserName'>): MessageParts | null {
  const name = item.relatedUserName;
  if (!hasUserPage(name)) return null;
  const at = item.message.indexOf(name);
  if (at < 0) return null;
  return { before: item.message.slice(0, at), name, after: item.message.slice(at + name.length) };
}
