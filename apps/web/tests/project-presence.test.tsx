import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProjectPresence } from '@/components/projects/project-presence';

describe('ProjectPresence', () => {
  it('renders nothing when nobody is viewing', () => {
    const { container } = render(<ProjectPresence viewers={[]} viewerCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders one viewer in an accessible status region', () => {
    render(<ProjectPresence viewers={[{ userId: 'u1', displayName: 'Grace' }]} viewerCount={1} />);

    expect(screen.getByText('Viewing now')).toBeInTheDocument();
    expect(screen.getByText('Grace')).toBeInTheDocument();
    expect(
      screen.getByRole('status', {
        name: /Active project viewers: Grace\. Live presence is approximate and is not project membership or assignment\./,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByTitle(
        'Live presence is approximate and is not project membership or assignment.',
      ),
    ).toBeInTheDocument();
  });

  it('caps visible names at three and shows overflow from the full viewer count', () => {
    render(
      <ProjectPresence
        viewers={[
          { userId: 'u1', displayName: 'Grace' },
          { userId: 'u2', displayName: 'Ada' },
          { userId: 'u3', displayName: 'Lin' },
          { userId: 'u4', displayName: 'Sam' },
          { userId: 'u5', displayName: 'Kai' },
        ]}
        viewerCount={5}
      />,
    );

    expect(screen.getByText('Grace, Ada, Lin +2')).toBeInTheDocument();
    expect(
      screen.getByRole('status', {
        name: /Active project viewers: Grace, Ada, Lin and 2 more\./,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Sam')).not.toBeInTheDocument();
  });
});
