import { NotificationType } from './Enums/enum';
import { NotificationItem } from '../Models/interfaces';
import { hasUserPage } from './deleted-users';

// Either a page (route) or the book's popup (#189), never both
export interface NotificationLink {
  route?: string;
  queryParams?: Record<string, string>;
  popup?: { bookId: number; reviewId: number | null };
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
export function notificationLink(
  item: Pick<NotificationItem, 'type' | 'bookId' | 'relatedUserName' | 'reviewId'>,
): NotificationLink | null {
  if (item.bookId == null && !ABOUT_A_PERSON.has(item.type)) return null;
  // A friend reviewed a book I own (#189): the popup on my copy, on their review
  if (item.type === NotificationType.FriendReviewed && item.bookId != null) {
    return { popup: { bookId: item.bookId, reviewId: item.reviewId }, label: 'Open review' };
  }
  // A friend added a book I can see (#189): the popup on their book
  if (item.type === NotificationType.FriendAddedBook && item.bookId != null) {
    return { popup: { bookId: item.bookId, reviewId: null }, label: 'Open book' };
  }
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

// The message in parts, so the page can make some of them links: the first time it names the
// related person (#144) opens their page, and, when the notification opens the book's popup,
// the first time it names the book (#189) opens that. A name or title that isn't in the text,
// or a deleted account, stays plain text. Without either, it's the whole message as one part.
export interface MessagePart { text: string; kind: 'text' | 'user' | 'book'; }

type Linked = { at: number; text: string; kind: 'user' | 'book' };

export function messageParts(
  item: Pick<NotificationItem, 'message' | 'type' | 'bookId' | 'bookTitle' | 'relatedUserName' | 'reviewId'>,
): MessagePart[] {
  const message = item.message;
  const linked: Linked[] = [];
  const name = item.relatedUserName;
  if (hasUserPage(name)) {
    const at = message.indexOf(name);
    if (at >= 0) linked.push({ at, text: name, kind: 'user' });
  }
  const title = item.bookTitle;
  if (title && notificationLink(item)?.popup) {
    const user = linked[0];
    let at = message.indexOf(title);
    // A title that overlaps the name (it contains it, say) is looked for after the name
    if (user && at >= 0 && at < user.at + user.text.length && user.at < at + title.length) {
      at = message.indexOf(title, user.at + user.text.length);
    }
    if (at >= 0) linked.push({ at, text: title, kind: 'book' });
  }

  const parts: MessagePart[] = [];
  let from = 0;
  for (const part of linked.sort((a, b) => a.at - b.at)) {
    if (part.at > from) parts.push({ text: message.slice(from, part.at), kind: 'text' });
    parts.push({ text: part.text, kind: part.kind });
    from = part.at + part.text.length;
  }
  if (from < message.length) parts.push({ text: message.slice(from), kind: 'text' });
  return parts;
}
