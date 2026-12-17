// A component the page points out (an evaluation's bottleneck) says so on the canvas.
// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react';
import SimNode, { type SimNodeData } from '../SimNode';
import { MetricsContext } from '../MetricsContext';
import { defaultsForKind } from '../../engine/types';
import editor from '../../../locales/pt/editor.json';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'pt', fallbackLng: 'pt', resources: { pt: { translation: { editor } } }, interpolation: { escapeValue: false } });
});

function mount(highlighted: string[]) {
  const props = {
    id: 'db', data: { config: defaultsForKind('database', 'db', 'Banco') } as SimNodeData, selected: false, type: 'sim', zIndex: 0, isConnectable: true,
    positionAbsoluteX: 0, positionAbsoluteY: 0, dragging: false, draggable: true, selectable: true, deletable: true,
  } as NodeProps<Node<SimNodeData>>;
  render(
    <I18nextProvider i18n={i18n}>
      <ReactFlowProvider>
        <MetricsContext.Provider value={{ metrics: {}, edgeFlow: {}, running: false, selectedId: null, highlighted }}>
          <SimNode {...props} />
        </MetricsContext.Provider>
      </ReactFlowProvider>
    </I18nextProvider>,
  );
}

describe('SimNode highlight', () => {
  it('labels a highlighted component as a bottleneck', () => {
    mount(['db']);
    expect(screen.getByText('gargalo')).toBeInTheDocument();
  });

  it('shows no label for the others', () => {
    mount(['api']);
    expect(screen.queryByText('gargalo')).not.toBeInTheDocument();
  });
});
