import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ShareButton, SharedBanner } from './ShareBar';

describe('ShareButton', () => {
  it('copies the link and says so', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<ShareButton url="https://itinera.test/?t=abc" />);
    await user.click(screen.getByRole('button', { name: 'Share link' }));
    expect(writeText).toHaveBeenCalledWith('https://itinera.test/?t=abc');
    expect(await screen.findByRole('button', { name: /link copied/i })).toBeInTheDocument();
  });

  it('shows the link to copy by hand when the clipboard is blocked', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    render(<ShareButton url="https://itinera.test/?t=abc" />);
    await user.click(screen.getByRole('button', { name: 'Share link' }));
    expect(await screen.findByLabelText('Share link')).toHaveValue('https://itinera.test/?t=abc');
  });
});

describe('SharedBanner', () => {
  it('offers to keep a copy, once', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onPlanOwn = vi.fn();
    const { rerender } = render(<SharedBanner saved={false} onSave={onSave} onPlanOwn={onPlanOwn} />);
    await user.click(screen.getByRole('button', { name: 'Save to My trips' }));
    await user.click(screen.getByRole('button', { name: 'Plan your own' }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onPlanOwn).toHaveBeenCalledOnce();

    rerender(<SharedBanner saved onSave={onSave} onPlanOwn={onPlanOwn} />);
    expect(screen.getByRole('button', { name: /saved to my trips/i })).toBeDisabled();
  });
});
