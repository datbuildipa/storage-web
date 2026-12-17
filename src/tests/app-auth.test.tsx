import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '@/App';
import { useAuthStore } from '@/stores/auth.store';

describe('App Authentication & Token RAM Security', () => {
  it('renders GitHub Token connection screen when unauthenticated and never writes token to Web Storage', async () => {
    render(<App />);

    const heading = await screen.findByText(/Kết nối tài khoản GitHub/i);
    expect(heading).toBeInTheDocument();

    // Verify token is null initially and LocalStorage/SessionStorage hold zero token data
    expect(useAuthStore.getState().token).toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
