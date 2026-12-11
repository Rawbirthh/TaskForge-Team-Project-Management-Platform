import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LandingPage } from '@/pages/landing-page';

describe('LandingPage', () => {
  it('shows product and demo entry points', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Plan work. Ship together.' })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: /open workspace/i })
        .some((l) => l.getAttribute('href') === '/app'),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('link', { name: /create account/i })
        .some((l) => l.getAttribute('href') === '/register'),
    ).toBe(true);
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/login');
    expect(screen.getByText('Get started quickly')).toBeInTheDocument();
    expect(screen.getByText(/Simple setup/i)).toBeInTheDocument();
  });
});
