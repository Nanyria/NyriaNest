import { NotificationType } from './Enums/enum';

export interface NotificationLink {
  route: string;
  queryParams?: Record<string, string>;
  label: string;
}

// Where a notification leads when clicked, by its type: NotificationItem has no link of its own.
// null = nowhere to go (the notification is only read). Add types here as their pages exist.
export function notificationLink(type: NotificationType): NotificationLink | null {
  switch (type) {
    case NotificationType.FriendRequestReceived:
    case NotificationType.FriendRequestAccepted:
    case NotificationType.SharingEnded:
      return { route: '/friends', label: 'Open Friends' };

    // The owner (#85): a friend asks, the queue opens again, or a reminder
    case NotificationType.LoanRequested:
      return { route: '/my/owned-books', queryParams: { show: 'requests' }, label: 'Answer requests' };
    // The owner: a friend says it's back, or a reminder to confirm
    case NotificationType.ReturnMarked:
      return { route: '/my/owned-books', queryParams: { show: 'returns' }, label: 'Confirm return' };
    // The owner: an admin lent, returned, took down or restored a book, or cancelled a request
    case NotificationType.BookLoanChangedByAdmin:
    case NotificationType.BookStatusChangedByAdmin:
      return { route: '/my/owned-books', label: 'Open Owned books' };

    // The friend: the owner lent them the book
    case NotificationType.LoanRequestAccepted:
      return { route: '/my/loans', label: 'Open Loans' };
    // The friend: declined, lent to someone else (queued now), expired or cancelled by an
    // admin; or the book is back and the owner has been asked again
    case NotificationType.LoanRequestAnswered:
    case NotificationType.ReservationAvailable:
      return { route: '/my/requests', label: 'Open Requests' };
    // The friend: the owner confirmed the return (Loans' history comes with 10e)
    case NotificationType.ReturnConfirmed:
      return { route: '/my/loans', label: 'Open Loans' };

    default:
      return null;
  }
}
