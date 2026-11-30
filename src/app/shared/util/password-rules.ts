import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Mirrors the backend `StrongPassword` rule: 8–128 characters with at least one letter and one digit. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Hint text shown under every «new password» field (add the closing period where it ends a sentence). */
export const PASSWORD_HINT = '8 أحرف على الأقل وفيها حرف ورقم';

export type PasswordProblem = 'required' | 'minlength' | 'maxlength' | 'letter' | 'digit';

const MESSAGES: Readonly<Record<PasswordProblem, string>> = {
  required: 'كلمة المرور مطلوبة.',
  minlength: `كلمة المرور لا تقل عن ${PASSWORD_MIN_LENGTH} أحرف.`,
  maxlength: `كلمة المرور لا تزيد عن ${PASSWORD_MAX_LENGTH} حرفًا.`,
  letter: 'يجب أن تحتوي كلمة المرور على حرف.',
  digit: 'يجب أن تحتوي كلمة المرور على رقم.',
};

/** First rule the password breaks, or `null` when it is acceptable. `\p{Nd}` matches any Unicode decimal digit, like .NET `\d`. */
export function passwordProblem(value: string): PasswordProblem | null {
  if (!value) return 'required';
  if (value.length < PASSWORD_MIN_LENGTH) return 'minlength';
  if (value.length > PASSWORD_MAX_LENGTH) return 'maxlength';
  if (!/\p{L}/u.test(value)) return 'letter';
  if (!/\p{Nd}/u.test(value)) return 'digit';
  return null;
}

/** Arabic message for the first broken rule of `value`, or `null`. */
export function passwordMessage(value: string): string | null {
  const problem = passwordProblem(value);
  return problem ? MESSAGES[problem] : null;
}

/**
 * Validator for the length / letter / digit rules; an empty value is left to `Validators.required`.
 * Error keys: `minlength`, `maxlength`, `letter`, `digit`.
 */
export function strongPassword(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = String(control.value ?? '');
    if (!value) return null;
    const errors: ValidationErrors = {};
    if (value.length < PASSWORD_MIN_LENGTH) errors['minlength'] = { requiredLength: PASSWORD_MIN_LENGTH, actualLength: value.length };
    if (value.length > PASSWORD_MAX_LENGTH) errors['maxlength'] = { requiredLength: PASSWORD_MAX_LENGTH, actualLength: value.length };
    if (!/\p{L}/u.test(value)) errors['letter'] = true;
    if (!/\p{Nd}/u.test(value)) errors['digit'] = true;
    return Object.keys(errors).length ? errors : null;
  };
}

/** Arabic message for the validation errors of a password control (`required` plus `strongPassword()` keys). */
export function passwordErrorMessage(errors: ValidationErrors | null): string | null {
  if (!errors) return null;
  for (const key of ['required', 'minlength', 'maxlength', 'letter', 'digit'] as const) {
    if (errors[key]) return MESSAGES[key];
  }
  return null;
}
