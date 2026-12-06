import { AbstractControl, FormControl, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { passwordRulesValidator } from './password-rules';
import { notBlank } from './validators';

// Settings: the account page's types and form rules

export type LoadState = 'loading' | 'ready' | 'error';
export type Card = 'profile' | 'email' | 'password';
export type AccountRow = 'email' | 'password';
export type SectionId = 'profile' | 'security';

// Where focus goes when a row's form opens
export const FIRST_FIELD: Record<AccountRow, string> = { email: 'newEmail', password: 'currentPassword' };

// Same limit as the API (UserLimits.BioMaxLength)
export const BIO_MAX_LENGTH = 300;

// The typed email is the one the account already has (case and spaces don't count)
export const isSameEmail = (typed: string, current: string): boolean =>
  typed.trim().toLowerCase() === current.toLowerCase();

export const passwordsMatch = (group: AbstractControl): ValidationErrors | null => {
  const { newPassword, confirmPassword } = group.value;
  return confirmPassword && newPassword !== confirmPassword ? { mismatch: true } : null;
};

const text = (validators: ValidatorFn[]) => new FormControl('', { nonNullable: true, validators });

export const buildProfileForm = () =>
  new FormGroup({
    firstName: text([notBlank]),
    lastName: text([notBlank]),
    bio: text([Validators.maxLength(BIO_MAX_LENGTH)]),
  });

export const buildEmailForm = () =>
  new FormGroup({
    email: text([Validators.required, Validators.email]),
    currentPassword: text([Validators.required]),
  });

export const buildPasswordForm = () =>
  new FormGroup(
    {
      currentPassword: text([Validators.required]),
      newPassword: text([Validators.required, passwordRulesValidator]),
      confirmPassword: text([Validators.required]),
    },
    { validators: passwordsMatch },
  );

export type ProfileForm = ReturnType<typeof buildProfileForm>;
export type EmailForm = ReturnType<typeof buildEmailForm>;
export type PasswordForm = ReturnType<typeof buildPasswordForm>;
