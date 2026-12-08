/**
 * Auth Client - Frontend utilities for authentication.
 * Sessão real (2.1): o token é um JWT emitido pelo servidor; o usuário
 * guardado aqui é só um espelho do que GET /api/auth/user devolve.
 */

export interface AuthUser {
  id: number;
  email: string;
  name: string | null;
  isPremium: boolean;
}

export class AuthClient {
  private tokenKey = 'token';
  private userKey = 'user';

  getToken(): string | null {
    return localStorage.getItem(this.tokenKey);
  }

  setToken(token: string): void {
    localStorage.setItem(this.tokenKey, token);
  }

  removeToken(): void {
    localStorage.removeItem(this.tokenKey);
  }

  getUser(): AuthUser | null {
    const user = localStorage.getItem(this.userKey);
    return user ? JSON.parse(user) : null;
  }

  setUser(user: AuthUser): void {
    localStorage.setItem(this.userKey, JSON.stringify(user));
  }

  removeUser(): void {
    localStorage.removeItem(this.userKey);
  }

  isAuthenticated(): boolean {
    return !!this.getToken();
  }

  isPremium(): boolean {
    const user = this.getUser();
    return user?.isPremium === true;
  }

  /**
   * Identificador para o chat de IA: o id do usuário logado, ou um id
   * anônimo estável por navegador quando deslogado (nunca "guest-user").
   */
  getChatUserId(): string {
    const user = this.getUser();
    if (user) return `user-${user.id}`;
    const key = "chat-anon-id";
    let anon = localStorage.getItem(key);
    if (!anon) {
      anon = `anon-${crypto.randomUUID()}`;
      localStorage.setItem(key, anon);
    }
    return anon;
  }

  logout(): void {
    this.removeToken();
    this.removeUser();
  }

  getAuthHeaders(): Record<string, string> {
    const token = this.getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }
}

export const authClient = new AuthClient();
