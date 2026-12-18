import { FilePlusCorner, FolderOpen, Save, Share2, Trash, Trophy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { SandboxSummaryDto } from '../api/types';
import { clearDraft, readDraft, useAutosave, writeDraft } from '../persistence/autosave';
import { designFromHash, isShareHash } from '../persistence/shareLink';
import DrillsDialog from '../sandbox-ui/DrillsDialog';
import ShareDialog from '../sandbox-ui/ShareDialog';
import SimulatorEditor from '../simulator/SimulatorEditor';
import { controlButton } from '../simulator/ui/SimControls';
import type { DesignV2 } from '../simulator/ui/persistence';
import { useIsTouchLayout } from '../simulator/ui/useIsTouchLayout';

const UNSAVED_KEY = 'sandbox:unsaved';

/**
 * Free simulator: no targets, every control unlocked. Designs can be saved
 * by name; an open saved design autosaves, an unsaved one is kept locally.
 */
export default function SandboxPage() {
  const [list, setList] = useState<SandboxSummaryDto[]>([]);
  const [current, setCurrent] = useState<{ id: number | null; title: string; design: DesignV2 | null }>(() => ({
    id: null,
    title: 'Sem título',
    design: readDraft(UNSAVED_KEY)?.design ?? null,
  }));
  const [editorKey, setEditorKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<DesignV2 | null>(current.design);
  const isTouch = useIsTouchLayout();
  const [shared, setShared] = useState<DesignV2 | null>(null);
  const closeShare = useCallback(() => setShared(null), []);
  const [drillsOpen, setDrillsOpen] = useState(false);
  const closeDrills = useCallback(() => setDrillsOpen(false), []);
  // A design from a link, waiting for the user to give up the unsaved one.
  const [incoming, setIncoming] = useState<DesignV2 | null>(null);

  const currentId = current.id;
  const { status, schedule } = useAutosave(`sandbox:${currentId ?? 'none'}`, async (design) => {
    if (currentId !== null) await api.updateSandbox(currentId, { design });
  });

  const refresh = useCallback(() => {
    api.listSandbox().then(setList).catch(() => setError('Não foi possível carregar os desenhos salvos.'));
  }, []);
  useEffect(refresh, [refresh]);

  const onDesignChange = useCallback(
    (design: DesignV2) => {
      latest.current = design;
      // Unsaved designs live only in this browser until "Salvar".
      if (currentId === null) writeDraft(UNSAVED_KEY, design);
      else schedule(design);
    },
    [schedule, currentId],
  );

  const openShared = useCallback((design: DesignV2) => {
    latest.current = design;
    setIncoming(null);
    setCurrent({ id: null, title: 'Desenho compartilhado', design });
    setEditorKey((k) => k + 1);
  }, []);

  // Open the design of a share link, on load and when a link is pasted into
  // this tab. The unsaved draft has one slot, so ask before replacing it.
  const draftAtLoad = useRef(current.design);
  useEffect(() => {
    const receive = async (draft: DesignV2 | null) => {
      const { hash, pathname, search } = window.location;
      if (!isShareHash(hash)) return;
      // Without the fragment, a reload shows the user's edits, not the link again.
      window.history.replaceState(window.history.state, '', pathname + search);
      setError(null);
      try {
        const design = await designFromHash(hash);
        if (draft && JSON.stringify(draft) !== JSON.stringify(design)) setIncoming(design);
        else openShared(design);
      } catch {
        setError('Este link de desenho está incompleto ou corrompido.');
      }
    };
    // The editor has already stored its starting design by now, so the draft
    // that matters on load is the one read before it mounted.
    void receive(draftAtLoad.current);
    const onHashChange = () => void receive(readDraft(UNSAVED_KEY)?.design ?? null);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [openShared]);

  const saveNew = async () => {
    if (!latest.current) return;
    try {
      if (current.id === null) {
        const created = await api.createSandbox(current.title || 'Sem título', latest.current);
        clearDraft(UNSAVED_KEY);
        setCurrent({ id: created.id, title: created.title, design: created.design });
      } else {
        await api.updateSandbox(current.id, { title: current.title, design: latest.current });
      }
      setError(null);
      refresh();
    } catch {
      setError('Não foi possível salvar. O desenho continua guardado neste navegador.');
    }
  };

  const open = async (id: number) => {
    try {
      const row = await api.getSandbox(id);
      latest.current = row.design;
      setCurrent({ id: row.id, title: row.title, design: row.design });
      setEditorKey((k) => k + 1);
    } catch {
      setError('Não foi possível abrir esse desenho.');
    }
  };

  const remove = async (id: number) => {
    if (!window.confirm('Excluir este desenho salvo?')) return;
    await api.deleteSandbox(id).catch(() => setError('Não foi possível excluir.'));
    if (current.id === id) newDesign();
    refresh();
  };

  const newDesign = () => {
    clearDraft(UNSAVED_KEY);
    latest.current = null;
    setCurrent({ id: null, title: 'Sem título', design: null });
    setEditorKey((k) => k + 1);
  };

  const statusLabel =
    current.id === null
      ? 'Não salvo (guardado neste navegador)'
      : status === 'saving' || status === 'pending' ? 'Salvando…' : status === 'offline' ? 'Sem conexão: salvo neste navegador' : 'Salvo';

  return (
    <div>
      <div className="max-w-[1600px] mx-auto px-4 md:px-6 pt-6">
        <div className="tactical-panel p-3 flex flex-wrap items-center gap-2">
          <input
            value={current.title}
            onChange={(e) => setCurrent((c) => ({ ...c, title: e.target.value }))}
            aria-label="Título do desenho"
            className="w-56 bg-tactical-raised border border-tactical-border rounded-md px-2 py-1.5 text-sm text-tactical-text"
          />
          <button onClick={saveNew} className="px-3 py-1.5 text-sm rounded-md border border-signal-cyan text-signal-cyan hover:bg-signal-cyan/10 flex items-center gap-1.5">
            <Save className="w-4 h-4" aria-hidden /> Salvar
          </button>
          <button onClick={newDesign} className="px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text flex items-center gap-1.5">
            <FilePlusCorner className="w-4 h-4" aria-hidden /> Novo
          </button>
          <span className="text-xs text-tactical-label" role="status" aria-live="polite">{statusLabel}</span>
          {list.length > 0 && (
            <details className="ml-auto relative">
              <summary className="list-none cursor-pointer px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text flex items-center gap-1.5">
                <FolderOpen className="w-4 h-4" aria-hidden /> Meus desenhos ({list.length})
              </summary>
              <ul className="absolute right-0 mt-2 w-80 max-h-80 overflow-y-auto z-40 tactical-panel p-1 shadow-xl">
                {list.map((item) => (
                  <li key={item.id} className="flex items-center gap-1 rounded-md hover:bg-tactical-raised">
                    <button onClick={() => open(item.id)} className="flex-1 text-left px-2 py-1.5">
                      <div className="text-sm text-tactical-text truncate">{item.title}</div>
                      <div className="text-[11px] text-tactical-label">{new Date(item.updatedAt).toLocaleString('pt-BR')}</div>
                    </button>
                    <button onClick={() => remove(item.id)} aria-label={`Excluir ${item.title}`} className="p-2 text-tactical-label hover:text-signal-red">
                      <Trash className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        {incoming && (
          <div role="alert" className="mt-3 rounded-lg border border-signal-amber/50 bg-signal-amber/10 p-3 text-sm text-tactical-text flex flex-wrap items-center gap-2">
            <span className="mr-auto">O link traz outro desenho. Abrir substitui o seu desenho não salvo; para guardar o seu, use Salvar antes.</span>
            <button onClick={() => openShared(incoming)} className="px-3 py-1.5 rounded-md border border-signal-amber text-signal-amber hover:bg-signal-amber/10">Abrir o do link</button>
            <button onClick={() => setIncoming(null)} className="px-3 py-1.5 rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text">Ficar com o meu</button>
          </div>
        )}
        {error && <div role="alert" className="mt-3 rounded-lg border border-signal-red/50 bg-signal-red/10 p-3 text-sm text-signal-red">{error}</div>}
      </div>
      <SimulatorEditor
        key={editorKey}
        initialDesign={current.design}
        onDesignChange={onDesignChange}
        reportInitialDesign
        controlsExtra={
          <>
            <button type="button" onClick={() => setDrillsOpen(true)} className={controlButton(isTouch)}>
              <Trophy className="w-4 h-4" aria-hidden /> Desafios
            </button>
            <button type="button" onClick={() => setShared(latest.current)} className={controlButton(isTouch)}>
              <Share2 className="w-4 h-4" aria-hidden /> Compartilhar
            </button>
          </>
        }
      />
      <DrillsDialog open={drillsOpen} onClose={closeDrills} />
      <ShareDialog design={shared} onClose={closeShare} />
    </div>
  );
}
