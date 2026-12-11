import axios from 'axios';
import { CSRF_HEADER, isSessionActive, readCsrfToken, setSessionActive } from './sessionState';

// Le JWT de session vit dans un cookie httpOnly posé par le backend (voir
// backend/src/lib/sessionCookie.ts) : le JavaScript ne le voit jamais, une
// faille XSS ne peut donc pas l'exfiltrer. Les requêtes sont same-origin
// (/api est servi par le même nginx), le navigateur joint le cookie seul.
export const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
});

// Protection CSRF : recopie le jeton du cookie `thyro_csrf` dans l'en-tête
// attendu par le backend (lu à chaque requête : il change à chaque connexion).
api.interceptors.request.use((config) => {
  const token = readCsrfToken();
  if (token) config.headers.set(CSRF_HEADER, token);
  return config;
});

// Ancienne clé localStorage du JWT, avant le passage au cookie httpOnly.
// Lue une seule fois pour migrer la session (voir restoreSession), puis effacée.
const LEGACY_TOKEN_KEY = 'thyro_token';

// Handle 401 globally
api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && isSessionActive()) {
      setSessionActive(false);
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

// Retrouve la session au démarrage de l'app : l'utilisateur si le cookie est
// valide, null sinon. Migre au passage un JWT resté en localStorage vers le
// cookie httpOnly. Une seule exécution par chargement de page : le double
// appel des effets en StrictMode (dev) ne doit pas lancer deux migrations
// concurrentes, dont l'une verrait déjà le localStorage vidé.
let sessionRestore: Promise<import('../types').User | null> | null = null;

export function restoreSession(): Promise<import('../types').User | null> {
  sessionRestore ??= (async () => {
    const legacyToken = localStorage.getItem(LEGACY_TOKEN_KEY);
    if (legacyToken) {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      // Corps `{}` et non `null` : express.json() refuse un JSON `null`.
      await api.post('/auth/session', {}, { headers: { Authorization: `Bearer ${legacyToken}` } }).catch(() => undefined);
    }
    try {
      const { data } = await api.get<import('../types').User>('/auth/me');
      return data;
    } catch {
      return null;
    }
  })();
  return sessionRestore;
}

// Tests uniquement.
export function resetSessionRestoreForTests(): void {
  sessionRestore = null;
}

// ── Auth
export const authApi = {
  login: (email: string, password: string) =>
    api.post<{ user: import('../types').User }>('/auth/login', { email, password }),
  register: (data: { email: string; password: string; name: string; birthDate?: string }) =>
    api.post<{ message: string }>('/auth/register', data),
  verifyEmail: (token: string) =>
    api.post<{ user: import('../types').User }>('/auth/verify-email', { token }),
  resendVerification: (email: string) =>
    api.post<{ message: string }>('/auth/resend-verification', { email }),
  forgotPassword: (email: string) =>
    api.post<{ message: string }>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) =>
    api.post<{ message: string }>('/auth/reset-password', { token, password }),
  me: () => api.get<import('../types').User>('/auth/me'),
  // Liaison/déliaison de Google à un compte déjà connecté (voir
  // oidc.controller.ts). `linkGoogle` est un POST (pas un simple <a href>)
  // pour que l'intercepteur axios attache le header Authorization — requis
  // par la route, protégée par `authenticate`. Le frontend fait ensuite
  // lui-même la navigation plein-page vers l'URL Google renvoyée.
  linkGoogle: () => api.post<{ url: string }>('/auth/oidc/google/link'),
  unlinkGoogle: () => api.delete<{ message: string }>('/auth/oidc/google/link'),
  // Échange le code opaque à usage unique reçu sur /oauth/callback?code=...
  // contre le cookie de session (voir backend oidc.controller.ts#googleExchange).
  exchangeOidcCode: (code: string) => api.post('/auth/oidc/exchange', { code }),
  // Connexion/déconnexion Google Health (poids/FC/sommeil, ex: Pixel Watch)
  // — voir backend googleHealth.controller.ts. Même logique que
  // linkGoogle/unlinkGoogle : POST authentifié,
  // navigation plein-page ensuite faite par le frontend.
  linkGoogleHealth: () => api.post<{ url: string }>('/integrations/google-health/link'),
  unlinkGoogleHealth: () => api.delete<{ message: string }>('/integrations/google-health/link'),
  // Relit les `days` derniers jours (90 au plus) en arrière-plan.
  resyncGoogleHealth: (days: number) => api.post<{ days: number }>('/integrations/google-health/resync', { days }),
};

// ── Sécurité du compte
export const securityApi = {
  events: () => api.get<import('../types').AuthEvent[]>('/profile/security/events'),
};

// ── Daily entries
export const entriesApi = {
  list: (params?: { from?: string; to?: string; limit?: number }) =>
    api.get<{ entries: import('../types').DailyEntry[]; total: number }>('/entries', { params }),
  getByDate: (date: string) =>
    api.get<import('../types').DailyEntry | null>(`/entries/${date}`),
  upsert: (data: Partial<import('../types').DailyEntry> & { date: string }) =>
    api.post<import('../types').DailyEntry>('/entries', data),
  delete: (date: string) => api.delete(`/entries/${date}`),
};

// ── Lab results
export const labApi = {
  list: () => api.get<import('../types').LabResult[]>('/lab-results'),
  create: (data: Partial<import('../types').LabResult> & { date: string }) =>
    api.post<import('../types').LabResult>('/lab-results', data),
  update: (id: string, data: Partial<import('../types').LabResult>) =>
    api.put<import('../types').LabResult>(`/lab-results/${id}`, data),
  delete: (id: string) => api.delete(`/lab-results/${id}`),
  // Import de bilans PDF (multipart) : un brouillon par fichier, à relire puis confirmer.
  importFiles: (
    files: File[],
    opts: { password?: string; remember?: boolean; passwordLabel?: string; forceAi?: boolean } = {}
  ) => {
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    if (opts.password) form.append('password', opts.password);
    if (opts.remember) form.append('remember', 'true');
    if (opts.passwordLabel) form.append('passwordLabel', opts.passwordLabel);
    if (opts.forceAi) form.append('forceAi', 'true');
    return api.post<{ results: import('../types').ImportFileResult[] }>('/lab-results/import', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  confirmImport: (documentId: string, data: Partial<import('../types').LabResult> & { date: string }) =>
    api.post<import('../types').LabResult>(`/lab-results/import/${documentId}/confirm`, data),
  discardImport: (documentId: string) => api.delete(`/lab-results/import/${documentId}`),
  downloadDocument: (documentId: string) =>
    api.get<Blob>(`/lab-results/documents/${documentId}`, { responseType: 'blob' }),
};

// ── Accès Pro : paiement Stripe et codes promo
export const billingApi = {
  checkout: () => api.post<{ url: string }>('/billing/checkout'),
  portal: () => api.post<{ url: string }>('/billing/portal'),
  redeem: (code: string) =>
    api.post<{ entitlements: import('../types').Entitlements }>('/billing/redeem', { code }),
};

// ── Mots de passe de PDF mémorisés (import de bilans)
export const pdfPasswordsApi = {
  list: () => api.get<import('../types').PdfPasswordEntry[]>('/pdf-passwords'),
  create: (data: { label: string; password: string }) =>
    api.post<import('../types').PdfPasswordEntry>('/pdf-passwords', data),
  remove: (id: string) => api.delete(`/pdf-passwords/${id}`),
  removeAll: () => api.delete<{ success: boolean; deleted: number }>('/pdf-passwords'),
};

// ── Consentement à l'extraction par IA (repli de l'import de bilans)
export const aiConsentApi = {
  set: (consent: boolean, always?: boolean) =>
    api.put<{ aiExtractionConsentAt: string | null; aiExtractionAlways: boolean }>('/profile/ai-extraction-consent', {
      consent,
      ...(always === undefined ? {} : { always }),
    }),
};

// ── Medications
export const medApi = {
  list: () => api.get<import('../types').Medication[]>('/medications'),
  create: (data: Partial<import('../types').Medication> & { name: string; dosage: number; startDate: string }) =>
    api.post<import('../types').Medication>('/medications', data),
  update: (id: string, data: Partial<import('../types').Medication> & { doseChange?: import('../types').DoseChangeInput }) =>
    api.put<import('../types').Medication>(`/medications/${id}`, data),
  delete: (id: string) => api.delete(`/medications/${id}`),
  // ── Historique de posologie
  deleteDoseChange: (id: string, changeId: string) => api.delete(`/medications/${id}/dose-changes/${changeId}`),
  // ── Checklist des prises quotidiennes
  listIntakes: (date: string) =>
    api.get<import('../types').MedicationIntake[]>('/medications/intakes', { params: { date } }),
  markTaken: (id: string, date: string, time: string) =>
    api.post<import('../types').MedicationIntake>(`/medications/${id}/intake`, { date, time }),
  markUntaken: (id: string, date: string, time: string) =>
    api.delete(`/medications/${id}/intake`, { data: { date, time } }),
};

// ── Appointments
export const apptApi = {
  list: () => api.get<import('../types').Appointment[]>('/appointments'),
  create: (data: Partial<import('../types').Appointment> & { date: string; type: import('../types').AppointmentType }) =>
    api.post<import('../types').Appointment>('/appointments', data),
  update: (id: string, data: Partial<import('../types').Appointment>) =>
    api.put<import('../types').Appointment>(`/appointments/${id}`, data),
  delete: (id: string) => api.delete(`/appointments/${id}`),
};

// ── Analytics
export const analyticsApi = {
  overview: (days = 90) =>
    api.get<import('../types').AnalyticsOverview>('/analytics/overview', { params: { days } }),
  report: (from: string, to: string) =>
    api.get<import('../types').ReportData>('/analytics/report', { params: { from, to } }),
  symptoms: (days = 30) =>
    api.get<{ period: object; frequency: Record<string, { count: number; avgSeverity: number }> }>(
      '/analytics/symptoms', { params: { days } }
    ),
};

// ── Profile
export const profileApi = {
  get: () => api.get<import('../types').UserProfile>('/profile'),
  update: (data: Partial<import('../types').UserProfile>) => api.put<import('../types').UserProfile>('/profile', data),
};

// ── Rappels par email
export const notificationsApi = {
  get: () => api.get<import('../types').NotificationSettings>('/profile/notifications'),
  update: (data: Omit<import('../types').NotificationSettings, 'emailEnabled'> & { timezone?: string }) =>
    api.put<import('../types').NotificationSettings>('/profile/notifications', data),
};

// ── Mes données (RGPD) : export complet et suppression du compte
export const accountApi = {
  export: () => api.get<Blob>('/account/export', { responseType: 'blob' }),
  // { password } pour un compte avec mot de passe, { confirmEmail } pour un compte Google seul
  remove: (data: { password?: string; confirmEmail?: string }) => api.delete('/account', { data }),
};

// ── Articles & encarts
export const articlesApi = {
  list: (kind?: import('../types').ArticleKind) =>
    api.get<import('../types').ArticleSummary[]>('/articles', { params: kind ? { kind } : undefined }),
  get: (slug: string) => api.get<import('../types').Article>(`/articles/${slug}`),
  adminList: () => api.get<import('../types').Article[]>('/articles/admin/all'),
  create: (data: Partial<import('../types').Article> & { title: string; content: string }) =>
    api.post<import('../types').Article>('/articles/admin', data),
  update: (id: string, data: Partial<import('../types').Article>) =>
    api.put<import('../types').Article>(`/articles/admin/${id}`, data),
  delete: (id: string) => api.delete(`/articles/admin/${id}`),
};
