// Fuel ships Portuguese only, so these assertions use the pt labels.
// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react';
import GroupNode, { groupFrameStyle } from '../GroupNode';
import { GROUP_PALETTE, type GroupNodeData } from '../groups';
import editor from '../../../locales/pt/editor.json';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'pt', fallbackLng: 'pt', resources: { pt: { translation: { editor } } }, interpolation: { escapeValue: false } });
});

function mount(data: GroupNodeData) {
  const props: NodeProps<Node<GroupNodeData>> = {
    id: 'g1', data, selected: false, type: 'canvasGroup', zIndex: 0, isConnectable: false,
    positionAbsoluteX: 0, positionAbsoluteY: 0, dragging: false, draggable: true, selectable: true, deletable: false,
  };
  render(
    <I18nextProvider i18n={i18n}>
      <ReactFlowProvider>
        <GroupNode {...props} />
      </ReactFlowProvider>
    </I18nextProvider>,
  );
  return screen.getByRole('group', { name: `Grupo ${data.label}` });
}

describe('GroupNode colors', () => {
  it('keeps the neutral frame without a color or opacity', () => {
    const frame = mount({ label: 'Região A' });
    expect(frame.getAttribute('style')).toBeNull();
    expect(frame.className).toContain('border-slate-300');
  });

  it('paints border, title and fill with the chosen color', () => {
    const frame = mount({ label: 'Subrede pública', color: 'green', opacity: 0.3 });
    expect(frame.dataset.color).toBe('green');
    expect(frame.style.getPropertyValue('--group-dark')).toBe(GROUP_PALETTE.green.dark);
    expect(frame.style.getPropertyValue('--group-light')).toBe(GROUP_PALETTE.green.light);
    expect(frame.className).not.toContain('border-slate-300');
    const style = groupFrameStyle({ color: 'green', opacity: 0.3 })!;
    expect(style.borderColor).toBe('var(--group)');
    expect(style.color).toBe('var(--group)');
    expect(style.backgroundColor).toBe('color-mix(in srgb, var(--group) 30%, transparent)');
  });

  it('uses a light default fill for a color without an opacity, and gray for an opacity without a color', () => {
    expect(groupFrameStyle({ color: 'violet' })!.backgroundColor).toBe('color-mix(in srgb, var(--group) 8%, transparent)');
    expect(groupFrameStyle({ opacity: 0.2 })).toMatchObject({ '--group-dark': GROUP_PALETTE.slate.dark });
    expect(groupFrameStyle({})).toBeNull();
  });
});
