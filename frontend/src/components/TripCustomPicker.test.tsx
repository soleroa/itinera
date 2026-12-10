import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TripCustomPicker } from './TripCustomPicker';
import { flight, stay } from '../test/fixtures';
import type { Choice, Flight, ReturnFlight } from '../types';

const back = (airline: string, price: number, stops = 0, hour = 18): ReturnFlight => ({
  airline,
  price,
  stops,
  departure: `2027-05-20T${hour}:00:00+02:00`,
  arrival: `2027-05-20T${hour + 3}:30:00+02:00`,
});

const RETURNS = [back('Cheap Back', 300, 1, 6), back('Mid Back', 380, 0, 12), back('Late Back', 450, 0, 20)];

/** An open-jaw flight: 500 out, cheapest return 300, so 800 in and out. */
const openJaw = (airline: string, outbound: number, recommended = false): Choice<Flight> => ({
  ...flight,
  airline,
  outboundPrice: outbound,
  totalPrice: outbound + RETURNS[0].price,
  returnFlight: RETURNS[0],
  returns: RETURNS,
  recommended,
});

const stays = [[{ ...stay, recommended: true }]];

const setup = (flights: Choice<Flight>[]) => {
  const onChoose = vi.fn();
  const user = userEvent.setup();
  render(<TripCustomPicker flights={flights} stays={stays} cities={['Rome']} reason="Best value" maxBudget={null} onChoose={onChoose} />);
  return { user, onChoose };
};

describe('TripCustomPicker: choosing the return flight', () => {
  it('offers the returns of the selected flight, the cheapest preselected', () => {
    setup([openJaw('Out A', 500, true)]);
    const list = screen.getByRole('radiogroup', { name: 'Return flight' });
    const options = within(list).getAllByRole('radio');
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/the price shown is the return leg alone/i)).toBeInTheDocument();
    expect(screen.getByText('$1,400')).toBeInTheDocument(); // 800 flight + 600 stay
  });

  it('updates the total and the flight card when another return is picked', async () => {
    const { user } = setup([openJaw('Out A', 500, true)]);
    await user.click(screen.getByRole('radio', { name: /Return Late Back/ }));
    expect(screen.getByText('$1,550')).toBeInTheDocument(); // 500 + 450 + 600
    expect(screen.getAllByText(/Back: Late Back/).length).toBeGreaterThan(0);
  });

  it('chooses the trip with that return and drops the other returns on offer', async () => {
    const { user, onChoose } = setup([openJaw('Out A', 500, true)]);
    await user.click(screen.getByRole('radio', { name: /Return Mid Back/ }));
    await user.click(screen.getByRole('button', { name: /choose this trip/i }));

    const option = onChoose.mock.calls[0][0];
    expect(option.total).toBe(1480); // 500 + 380 + 600
    expect(option.flight.totalPrice).toBe(880);
    expect(option.flight.outboundPrice).toBe(500);
    expect(option.flight.returnFlight.airline).toBe('Mid Back');
    expect(option.flight.returns).toBeUndefined();
  });

  it('remembers the return picked for each flight', async () => {
    const { user } = setup([openJaw('Out A', 500, true), openJaw('Out B', 650)]);
    await user.click(screen.getByRole('radio', { name: /Return Late Back/ }));
    await user.click(screen.getByRole('radio', { name: /Out B/ }));
    expect(within(screen.getByRole('radiogroup', { name: 'Return flight' })).getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: /Out A/ }));
    expect(screen.getByRole('radio', { name: /Return Late Back/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('shows no return list for an ordinary round trip', () => {
    setup([{ ...flight, recommended: true }]);
    expect(screen.queryByRole('radiogroup', { name: 'Return flight' })).not.toBeInTheDocument();
  });
});
