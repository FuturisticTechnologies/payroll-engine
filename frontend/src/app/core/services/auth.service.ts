import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, switchMap, tap } from 'rxjs';

import { apiUrl } from '../api/api-url';

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  tenant_id: string;
  permissions: string[];
}

interface CsrfTokenResponse {
  csrf_token: string;
}

interface LoginPayload {
  email: string;
  password: string;
}

const TOKEN_KEY = 'pf.accessToken';
const TENANT_KEY = 'pf.tenantId';
const PERMISSIONS_KEY = 'pf.permissions';
const TOKEN_EXPIRY_SKEW_MS = 5_000;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly authenticated = signal(this.hasCurrentStoredToken());
  /** True when the last sign-out was forced (expired token or 401), so login can explain why. */
  readonly sessionExpired = signal(false);
  /** Permission codes granted at login; empty when signed out. */
  readonly permissions = signal<string[]>(this.readStoredPermissions());

  token(): string | null {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      return null;
    }
    if (!this.isTokenCurrent(token)) {
      this.expireSession();
      return null;
    }
    return token;
  }

  /** True when the signed-in user holds the permission code. */
  can(permission: string): boolean {
    return this.authenticated() && this.permissions().includes(permission);
  }

  canAny(permissions: readonly string[]): boolean {
    return permissions.some((permission) => this.can(permission));
  }

  tenantId(): string | null {
    return localStorage.getItem(TENANT_KEY);
  }

  isAuthenticated(): boolean {
    return this.token() !== null;
  }

  login(payload: LoginPayload): Observable<TokenResponse> {
    return this.http.get<CsrfTokenResponse>(apiUrl('auth/csrf')).pipe(
      switchMap((csrf) =>
        this.http.post<TokenResponse>(apiUrl('auth/login'), payload, {
          headers: new HttpHeaders({ 'X-CSRF-Token': csrf.csrf_token }),
        }),
      ),
      tap((token) => {
        this.sessionExpired.set(false);
        this.storeToken(token);
      }),
    );
  }

  logout(): void {
    this.clearStoredSession();
    this.authenticated.set(false);
  }

  /** Signs out because the session ended, not because the user chose to. */
  expireSession(): void {
    this.logout();
    this.sessionExpired.set(true);
  }

  private clearStoredSession(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TENANT_KEY);
    localStorage.removeItem(PERMISSIONS_KEY);
    this.permissions.set([]);
  }

  private storeToken(token: TokenResponse): void {
    localStorage.setItem(TOKEN_KEY, token.access_token);
    localStorage.setItem(TENANT_KEY, token.tenant_id);
    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(token.permissions ?? []));
    this.permissions.set([...(token.permissions ?? [])]);
    this.authenticated.set(true);
  }

  private readStoredPermissions(): string[] {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(PERMISSIONS_KEY) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
    } catch {
      return [];
    }
  }

  private hasCurrentStoredToken(): boolean {
    const token = localStorage.getItem(TOKEN_KEY);
    return Boolean(token && this.isTokenCurrent(token));
  }

  private isTokenCurrent(token: string): boolean {
    const payload = this.decodeJwtPayload(token);
    if (!payload?.exp) {
      return false;
    }
    return payload.exp * 1000 > Date.now() + TOKEN_EXPIRY_SKEW_MS;
  }

  private decodeJwtPayload(token: string): { exp?: number } | null {
    const payload = token.split('.')[1];
    if (!payload) {
      return null;
    }
    try {
      const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
      return JSON.parse(atob(padded)) as { exp?: number };
    } catch {
      return null;
    }
  }
}
