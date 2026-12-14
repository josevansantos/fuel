// Autosave with a local safety net: every change is written to localStorage
// first, then sent to the API after a short pause. If the API is unreachable
// the draft stays local and is retried; a newer local draft wins on reload.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesignV2 } from '../simulator/ui/persistence';

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'offline';

interface Draft {
  design: DesignV2;
  savedAt: string;
}

const PREFIX = 'fuel:draft:';
export const AUTOSAVE_DELAY_MS = 800;
export const RETRY_DELAY_MS = 15_000;

export function readDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, design: DesignV2): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ design, savedAt: new Date().toISOString() } satisfies Draft));
  } catch {
    /* storage full or disabled: the API save still runs */
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/**
 * Pick what to show on load: the local draft when it is newer than the
 * server copy (an offline edit that never reached the API).
 */
export function newerDesign(server: { design: DesignV2; updatedAt: string } | null, draft: Draft | null): { design: DesignV2; fromDraft: boolean } | null {
  if (draft && (!server || Date.parse(draft.savedAt) > Date.parse(server.updatedAt))) return { design: draft.design, fromDraft: true };
  if (server) return { design: server.design, fromDraft: false };
  return null;
}

export function useAutosave(key: string, save: (design: DesignV2) => Promise<unknown>) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<DesignV2 | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback(async () => {
    const design = latest.current;
    if (!design) return;
    setStatus('saving');
    try {
      await saveRef.current(design);
      if (latest.current === design) {
        clearDraft(key);
        setStatus('saved');
      }
    } catch {
      setStatus('offline');
      timer.current = setTimeout(() => void flush(), RETRY_DELAY_MS);
    }
  }, [key]);

  const schedule = useCallback(
    (design: DesignV2) => {
      latest.current = design;
      writeDraft(key, design);
      setStatus('pending');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    },
    [key, flush],
  );

  // Push a draft left over from an offline session.
  const resumeDraft = useCallback(
    (design: DesignV2) => {
      latest.current = design;
      void flush();
    },
    [flush],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { status, schedule, resumeDraft };
}
