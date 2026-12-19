/** Normalised error every HTTP failure is mapped to (NFR-11: no server internals leak to the UI). */
export interface ApiError {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly correlationId?: string;
  /** The server's own stable error code (e.g. `Department.Inactive`), for the rare screen that must tell errors apart. */
  readonly serverCode?: string;
  /** Field-level validation messages, keyed by field name. */
  readonly details?: Readonly<Record<string, string>>;
}

export type ApiErrorCode =
  | 'unauthorized'
  | 'session_expired'
  | 'account_disabled'
  | 'rate_limited'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'rule_violation'
  | 'network'
  | 'unavailable'
  | 'server';

export function isApiError(value: unknown): value is ApiError {
  return typeof value === 'object' && value !== null && 'code' in value && 'status' in value;
}
