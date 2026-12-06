import { AbstractControl, ValidationErrors } from '@angular/forms';

// Required, and not just spaces (the API rejects both)
export const notBlank = (control: AbstractControl): ValidationErrors | null =>
  (control.value ?? '').trim() ? null : { required: true };
