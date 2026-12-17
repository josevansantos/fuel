// Earlier evaluations: each one whose design was kept can be restored or compared.
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EvaluationDto } from '../../api/types';
import { getChallenge } from '../../challenges';
import { starterDesign } from '../../challenges/graph';
import EvaluationHistory from '../EvaluationHistory';

const sim = getChallenge('desafio-encurtador-urls')!.simulation;
const metrics = { p95Ms: 80, successRate: 0.999, costPerHour: 1.5 };
const saved = (id: number, hasDesign: boolean): EvaluationDto => ({
  id, challengeId: 'desafio-encurtador-urls', designHash: 'h', passed: false, metrics, createdAt: `2026-12-1${id}T09:30:00Z`, challengeVersion: sim.version, hasDesign,
});

describe('EvaluationHistory', () => {
  it('offers to restore and compare only the evaluations whose design was kept', async () => {
    const onRestore = vi.fn();
    const onCompare = vi.fn();
    render(<EvaluationHistory history={[saved(2, true), saved(1, false)]} currentVersion={sim.version} onRestore={onRestore} onCompare={onCompare} />);

    expect(screen.getAllByRole('button', { name: /^Restaurar o desenho avaliado em/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /^Restaurar o desenho avaliado em/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Comparar com a avaliação de/ }));
    expect(onRestore).toHaveBeenCalledWith({ at: '2026-12-12T09:30:00Z', evaluationId: 2 });
    expect(onCompare).toHaveBeenCalledWith({ at: '2026-12-12T09:30:00Z', evaluationId: 2 });
  });

  it('restores a pending evaluation from the design kept in the browser', async () => {
    const onRestore = vi.fn();
    const design = starterDesign(sim);
    render(
      <EvaluationHistory
        history={[]}
        pending={[{ clientId: 'c-1', queuedAt: '2026-12-14T10:00:00Z', evaluation: { designHash: 'h', passed: true, metrics, challengeVersion: sim.version, design } }]}
        currentVersion={sim.version}
        onRestore={onRestore}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Restaurar o desenho avaliado em/ }));
    expect(onRestore).toHaveBeenCalledWith({ at: '2026-12-14T10:00:00Z', design });
    expect(screen.queryByRole('button', { name: /^Comparar/ })).not.toBeInTheDocument();
  });

  it('shows no actions column without handlers', () => {
    render(<EvaluationHistory history={[saved(2, true)]} currentVersion={sim.version} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
