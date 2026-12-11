// src/pages/OAuthCallbackPage.test.tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { OAuthCallbackPage } from './OAuthCallbackPage';
import { useAuthStore } from '../lib/store';

const exchangeOidcCodeMock = vi.fn();
const meMock = vi.fn();

vi.mock('../lib/api', () => ({
  authApi: {
    exchangeOidcCode: (...args: unknown[]) => exchangeOidcCodeMock(...args),
    me: (...args: unknown[]) => meMock(...args),
  },
}));

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/oauth/callback" element={<OAuthCallbackPage />} />
        <Route path="/dashboard" element={<div>DASHBOARD</div>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: null, isLoading: true });
});

describe('OAuthCallbackPage', () => {
  it('shows the error state without calling the API when the URL has no code', () => {
    renderAt('/oauth/callback');

    expect(screen.getByText('auth.oauthCallback.error')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'auth.oauthCallback.backToLogin' })).toBeInTheDocument();
    expect(exchangeOidcCodeMock).not.toHaveBeenCalled();
  });

  it('exchanges the code (the backend sets the session cookie), loads the user, then redirects to the dashboard', async () => {
    const user = { id: 'u1', name: 'Alice', email: 'alice@example.com' };
    exchangeOidcCodeMock.mockResolvedValue({ status: 204 });
    meMock.mockResolvedValue({ data: user });

    renderAt('/oauth/callback?code=one-time-code');

    expect(screen.getByText('auth.oauthCallback.loading')).toBeInTheDocument();
    expect(await screen.findByText('DASHBOARD')).toBeInTheDocument();
    expect(exchangeOidcCodeMock).toHaveBeenCalledTimes(1);
    expect(exchangeOidcCodeMock).toHaveBeenCalledWith('one-time-code');
    expect(useAuthStore.getState().user).toEqual(user);
    // Le JWT n'est plus jamais accessible au JavaScript.
    expect(localStorage.getItem('thyro_token')).toBeNull();
  });

  it('shows the error state when the exchange fails', async () => {
    exchangeOidcCodeMock.mockRejectedValue(new Error('invalid code'));

    renderAt('/oauth/callback?code=bad');

    expect(await screen.findByText('auth.oauthCallback.error')).toBeInTheDocument();
    expect(meMock).not.toHaveBeenCalled();
  });
});
