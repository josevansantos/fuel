// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StageBar from '../StageBar';

describe('StageBar', () => {
  it('marks the current stage, crosses the finished ones and shows the time left', () => {
    render(<StageBar stage="design" remaining={24 * 60_000 + 30_000} onAdvance={() => {}} onQuit={() => {}} />);
    expect(screen.getByText('3. Desenho')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('1. Requisitos')).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('timer', { name: 'Tempo restante na etapa Desenho' })).toHaveTextContent('24:30');
    expect(screen.getByText('Etapa: Desenho.')).toBeInTheDocument();
  });

  it('announces when one minute is left', () => {
    render(<StageBar stage="estimates" remaining={59_000} onAdvance={() => {}} onQuit={() => {}} />);
    expect(screen.getByText('Falta 1 minuto para o fim da etapa Estimativas.')).toBeInTheDocument();
  });

  it('offers only forward and quitting, never back', async () => {
    const onAdvance = vi.fn();
    const onQuit = vi.fn();
    render(<StageBar stage="requirements" remaining={300_000} onAdvance={onAdvance} onQuit={onQuit} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Avançar', 'Encerrar entrevista']);
    await userEvent.click(screen.getByRole('button', { name: 'Avançar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Encerrar entrevista' }));
    expect(onAdvance).toHaveBeenCalledOnce();
    expect(onQuit).toHaveBeenCalledOnce();
  });

  it('has no clock or buttons at the result', () => {
    render(<StageBar stage="result" remaining={null} onAdvance={() => {}} onQuit={() => {}} />);
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Entrevista concluída.')).toBeInTheDocument();
  });
});
