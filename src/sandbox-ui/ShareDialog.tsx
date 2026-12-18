import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Dialog from '../a11y/Dialog';
import { shareUrl } from '../persistence/shareLink';
import type { DesignV2 } from '../simulator/ui/persistence';

/** The link to a design as it is now; editing the canvas later does not change it. */
export default function ShareDialog({ design, onClose }: { design: DesignV2 | null; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual' | 'failed'>('idle');
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!design) return;
    let cancelled = false;
    setUrl('');
    setStatus('idle');
    shareUrl(design, window.location.origin).then(
      (link) => { if (!cancelled) setUrl(link); },
      () => { if (!cancelled) setStatus('failed'); },
    );
    return () => {
      cancelled = true;
    };
  }, [design]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      // The clipboard needs HTTPS or localhost; leave the link ready for Ctrl/Cmd+C.
      field.current?.focus();
      field.current?.select();
      setStatus('manual');
    }
  };

  return (
    <Dialog open={!!design} onClose={onClose} title="Compartilhar desenho">
      <p className="text-sm leading-relaxed text-tactical-dim">
        O link leva o desenho inteiro, com o cenário e a nota. Nada é enviado a um servidor: quem abrir precisa ter acesso a este Fuel ({window.location.host}). Para outra pessoa, use Exportar (.din).
      </p>
      <div className="mt-3 flex gap-2">
        <input
          ref={field}
          readOnly
          value={url}
          aria-label="Link do desenho"
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded-md border border-tactical-border bg-tactical-raised px-2 py-1.5 font-mono text-xs text-tactical-text"
        />
        <button
          type="button"
          data-autofocus
          onClick={copy}
          disabled={!url}
          className="shrink-0 rounded-md border border-signal-cyan px-3 py-1.5 text-sm text-signal-cyan hover:bg-signal-cyan/10 disabled:opacity-40 flex items-center gap-1.5"
        >
          {status === 'copied' ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />} Copiar link
        </button>
      </div>
      <p role="status" className="mt-2 min-h-4 text-xs text-tactical-label">
        {status === 'copied' && 'Link copiado.'}
        {status === 'manual' && 'O navegador bloqueou a cópia. O link está selecionado: use Ctrl/Cmd+C.'}
        {status === 'failed' && 'Não foi possível gerar o link. Use Exportar (.din).'}
      </p>
    </Dialog>
  );
}
