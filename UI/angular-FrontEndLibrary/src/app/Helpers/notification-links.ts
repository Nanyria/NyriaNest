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
    // The owner: a lent book is past its due date (#133)
    case NotificationType.LoanOverdue:
    // The owner: the friend who has the book requests an extension (#149)
    case NotificationType.LoanExtensionRequested:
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

    default:
      return null;
  }
}
