import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SavedTrip } from '../lib/saved-trips';
import { SavedTrips } from './SavedTrips';
import { option, trip } from '../test/fixtures';

const saved = (over: Partial<SavedTrip> = {}): SavedTrip => ({
  id: 'a',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  trip,
  option,
  plan: [{ places: ['Cerro Catedral', 'Isla Victoria'], itinerary: null }],
  ...over,
});

const noop = () => {};

describe('SavedTrips', () => {
  it('explains the empty state', () => {
    render(<SavedTrips trips={[]} onOpen={noop} onDelete={noop} onNew={noop} />);
    expect(screen.getByText(/nothing saved yet/i)).toBeInTheDocument();
    expect(screen.getByText('Saved in this browser only.')).toBeInTheDocument();
  });

  it('summarizes a draft trip', () => {
    render(<SavedTrips trips={[saved()]} onOpen={noop} onDelete={noop} onNew={noop} />);
    expect(screen.getByText('Bariloche')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText(/From Buenos Aires · 3 nights · 2 travelers/)).toBeInTheDocument();
    expect(screen.getByText(/\$1,400 flight \+ stay · 2 places picked/)).toBeInTheDocument();
  });

  it('marks a trip with every itinerary built as ready', () => {
    const itinerary = { hotel: {} as never, days: [{}, {}] as never, unresolved: [] };
    render(
      <SavedTrips trips={[saved({ plan: [{ places: ['x'], itinerary }] })]} onOpen={noop} onDelete={noop} onNew={noop} />,
    );
    expect(screen.getByText('Itinerary ready')).toBeInTheDocument();
    expect(screen.getByText(/2 days planned/)).toBeInTheDocument();
  });

  it('mentions sharing only when some trip is on the server', () => {
    render(
      <SavedTrips trips={[saved({ remote: { id: 'x', editKey: 'k' } })]} onOpen={noop} onDelete={noop} onNew={noop} />,
    );
    expect(screen.getByText(/open a trip and use Share link/)).toBeInTheDocument();
  });

  it('opens a trip and starts a new one', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onNew = vi.fn();
    render(<SavedTrips trips={[saved()]} onOpen={onOpen} onDelete={noop} onNew={onNew} />);
    await user.click(screen.getByRole('button', { name: /open/i }));
    expect(onOpen).toHaveBeenCalledWith('a');
    await user.click(screen.getByRole('button', { name: '+ New itinerary' }));
    expect(onNew).toHaveBeenCalledOnce();
  });

  it('asks before deleting, and lets you back out', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<SavedTrips trips={[saved()]} onOpen={noop} onDelete={onDelete} onNew={noop} />);

    await user.click(screen.getByRole('button', { name: 'Delete trip to Bariloche' }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Delete trip to Bariloche' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete trip to Bariloche' }));
    const footer = screen.getByRole('button', { name: 'Cancel' }).closest('footer')!;
    await user.click(within(footer).getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith('a');
  });
});
