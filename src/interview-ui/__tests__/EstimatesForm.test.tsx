// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EstimatesForm from '../EstimatesForm';

const question = { id: 'peak' as const, label: 'Pico de redirecionamentos/s', unit: 'redirecionamentos/s', answer: 150_000, source: 'estimativa' };

describe('EstimatesForm', () => {
  it('reads the number as typed and says how it was read', async () => {
    const onChange = vi.fn();
    render(<EstimatesForm question={question} value={null} onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Pico de redirecionamentos/s' });
    await userEvent.type(input, '150 mil');
    expect(onChange).toHaveBeenLastCalledWith(150_000);
    expect(screen.getByText('Lido como 150.000 redirecionamentos/s.')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'false');
  });

  it('flags what is not a number and keeps no value', async () => {
    const onChange = vi.fn();
    render(<EstimatesForm question={question} value={null} onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Pico de redirecionamentos/s' });
    await userEvent.type(input, 'muito');
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Não é um número positivo/)).toBeInTheDocument();
  });

  it('shows the value saved before a reload', () => {
    render(<EstimatesForm question={question} value={120_000} onChange={() => {}} />);
    expect(screen.getByRole('textbox', { name: 'Pico de redirecionamentos/s' })).toHaveValue('120000');
  });
});
