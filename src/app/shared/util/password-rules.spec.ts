import { FormControl, Validators } from '@angular/forms';
import { describe, expect, it } from 'vitest';
import { passwordErrorMessage, passwordMessage, passwordProblem, strongPassword } from './password-rules';

describe('password rules', () => {
  it('requires 8-128 characters with a letter and a digit', () => {
    expect(passwordProblem('')).toBe('required');
    expect(passwordProblem('abc123')).toBe('minlength');
    expect(passwordProblem('a1'.repeat(65))).toBe('maxlength');
    expect(passwordProblem('12345678')).toBe('letter');
    expect(passwordProblem('abcdefgh')).toBe('digit');
    expect(passwordProblem('abcdefg1')).toBeNull();
  });

  it('accepts Arabic letters and Arabic-Indic digits like the backend', () => {
    expect(passwordProblem('كلمةسر١٢٣')).toBeNull();
  });

  it('validator reports each broken rule and ignores empty values', () => {
    const v = strongPassword();
    expect(v(new FormControl(''))).toBeNull();
    expect(Object.keys(v(new FormControl('abc')) ?? {})).toEqual(['minlength', 'digit']);
    expect(v(new FormControl('abcdefg1'))).toBeNull();
  });

  it('maps errors and values to Arabic messages', () => {
    const control = new FormControl('abcdefgh', [Validators.required, strongPassword()]);
    expect(passwordErrorMessage(control.errors)).toContain('رقم');
    expect(passwordMessage('')).toContain('مطلوبة');
    expect(passwordErrorMessage(null)).toBeNull();
  });
});
