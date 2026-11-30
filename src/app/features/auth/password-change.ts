import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, switchMap } from 'rxjs';
import { API_BASE_URL } from '@core/api/api.config';
import { AuthService } from '@core/auth/auth.service';

/**
 * Self-service password change (`POST /auth/password`). The server rotates the security stamp (the old access token stops
 * working) and replaces the refresh cookie, so the session is renewed right after; the caller shows errors inline.
 */
@Injectable({ providedIn: 'root' })
export class PasswordChange {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly auth = inject(AuthService);

  change(currentPassword: string, newPassword: string): Observable<void> {
    return this.http
      .post(`${this.baseUrl}/auth/password`, { currentPassword, newPassword }, { headers: { 'X-Silent-Error': '1' } })
      .pipe(
        switchMap(() => this.auth.refresh()),
        map(() => undefined),
      );
  }
}
