// src/lib/sessionState.ts
// Vrai tant qu'un utilisateur est connecté (tenu à jour par le store
// d'authentification). Lu par l'intercepteur axios (lib/api.ts) : un 401 ne
// renvoie vers /login que si une session était ouverte — il a alors expiré ou
// été révoqué. Hors session (écran de login, vérification au démarrage), un
// 401 est une réponse normale qui ne doit pas recharger la page.
let sessionActive = false;

export function isSessionActive(): boolean {
  return sessionActive;
}

export function setSessionActive(active: boolean): void {
  sessionActive = active;
}

// Jeton CSRF « double-submit » : le backend le dépose dans le cookie lisible
// `thyro_csrf` avec la session, et exige sa recopie dans l'en-tête
// `X-CSRF-Token` des requêtes qui modifient des données (voir
// backend/src/lib/sessionCookie.ts). Un autre site ne peut pas lire ce cookie.
export const CSRF_HEADER = 'X-CSRF-Token';

export function readCsrfToken(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)thyro_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}
