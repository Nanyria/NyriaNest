// What the API shows instead of a deleted account's name (DeletedUsers.DisplayName, #90).
// It has no page (#144), so it never links anywhere.
export const DELETED_USER_NAME = 'Deleted user';

/** A user name that can link to its page: not empty, and not a deleted account */
export function hasUserPage(userName: string | null | undefined): userName is string {
  return !!userName && userName !== DELETED_USER_NAME;
}
