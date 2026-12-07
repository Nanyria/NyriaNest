// What the logged-in admin may do to a user (#48 finding 4, #63). The same rules as the
// API's AdminMayNotUpdate / AdminMayNotDelete in UserAdminService: the page uses them to
// disable what isn't allowed, and the API still refuses on its own.

export interface AdminCaller {
  userId: string | null;
  isSuperAdmin: boolean;
}

export const ROLE_OPTIONS = [
  { value: 'User', label: 'User', icon: 'person' },
  { value: 'Admin', label: 'Admin', icon: 'shield' },
  { value: 'SuperAdmin', label: 'SuperAdmin', icon: 'shield-fill' },
] as const;

/** The roles a new admin can get (#127): the form offers no plain User, though the API takes one */
export const ADMIN_ROLE_OPTIONS = ROLE_OPTIONS.filter((r) => r.value !== 'User');

export function roleLabel(role: string): string {
  return ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role;
}

export function roleIcon(role: string): string {
  return ROLE_OPTIONS.find((r) => r.value === role)?.icon ?? 'person';
}

export const isAdminRole = (role: string) => role === 'Admin' || role === 'SuperAdmin';

/** A SuperAdmin edits anyone but another SuperAdmin; an Admin edits regular users only. */
export function canEditUser(caller: AdminCaller, target: { userId: string; role: string }): boolean {
  if (caller.isSuperAdmin) return target.role !== 'SuperAdmin' || target.userId === caller.userId;
  return !isAdminRole(target.role);
}

/** Only a SuperAdmin changes roles, and never their own. */
export function canChangeRole(caller: AdminCaller, target: { userId: string; role: string }): boolean {
  return caller.isSuperAdmin && canEditUser(caller, target) && target.userId !== caller.userId;
}

/** Only a SuperAdmin sets another user's password. */
export function canSetPassword(caller: AdminCaller, target: { userId: string; role: string }): boolean {
  return caller.isSuperAdmin && canEditUser(caller, target);
}

/** Nobody deletes a SuperAdmin; only a SuperAdmin deletes an Admin. */
export function canDeleteUser(caller: AdminCaller, target: { role: string }): boolean {
  if (target.role === 'SuperAdmin') return false;
  if (target.role === 'Admin') return caller.isSuperAdmin;
  return true;
}

/** The delete dialog's message: the account is anonymised, not removed (#90). */
export function deleteUserMessage(userName: string): string {
  return `The account "${userName}" will be anonymised: its login, email, name, bio and picture are removed, ` +
    'and so are its books, friendships, open requests, reservations, notifications and reading list. ' +
    'Its ratings and finished requests stay, shown as "Deleted user"; the text of its reviews is removed. ' +
    "This can't be undone.";
}

/** Only a SuperAdmin creates admins (#127); Admins see the button disabled, for later. */
export function canCreateAdmin(caller: AdminCaller): boolean {
  return caller.isSuperAdmin;
}

/** Why an action is off, for the menu item's title. */
export function notAllowedReason(caller: AdminCaller): string {
  return caller.isSuperAdmin ? "A SuperAdmin can't be changed here." : 'Only a SuperAdmin can change an admin.';
}
