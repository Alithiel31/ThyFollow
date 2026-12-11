// src/lib/store.ts
import { create } from 'zustand';
import type { User } from '../types';
import { CSRF_HEADER, readCsrfToken, setSessionActive } from './sessionState';

// Le jeton de session n'est pas ici : il vit dans un cookie httpOnly que le
// JavaScript ne peut pas lire (voir lib/api.ts). Être connecté, c'est avoir
// un utilisateur chargé depuis /auth/me.
interface AuthState {
  user: User | null;
  isLoading: boolean;
  setAuth: (user: User) => void;
  logout: () => Promise<void>;
  setLoading: (v: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: true,
  setAuth: (user) => {
    setSessionActive(true);
    set({ user, isLoading: false });
  },
  logout: async () => {
    setSessionActive(false);
    // Le cookie httpOnly ne peut être effacé que par le serveur. fetch plutôt
    // qu'axios : un échec (réseau, 401) ne doit pas empêcher la déconnexion
    // locale, et le store reste indépendant du client API.
    const csrf = readCsrfToken();
    await fetch('/api/auth/logout', { method: 'POST', headers: csrf ? { [CSRF_HEADER]: csrf } : {} }).catch(
      () => undefined
    );
    set({ user: null, isLoading: false });
    window.location.href = '/login';
  },
  setLoading: (v) => set({ isLoading: v }),
}));
