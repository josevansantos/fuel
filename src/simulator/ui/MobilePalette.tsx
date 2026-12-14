// Touch component palette: a tap-to-add grid used inside a BottomSheet on
// phones/tablets where HTML5 drag-and-drop does not work. Tapping a component
// adds a node to the canvas (the editor places it at the viewport centre).

import { useTranslation } from 'react-i18next';
import { NODE_CATALOG, PALETTE_GROUPS, iconFor, itemDescriptionKey, itemName, paletteKey, type PaletteItem } from './nodeCatalog';

interface Props {
  onAdd: (item: PaletteItem) => void;
}

export default function MobilePalette({ onAdd }: Props) {
  const { t } = useTranslation();
  return (
    <div className="p-3">
      <p className="font-sans text-[11px] text-tactical-dim mb-3">
        {t('editor.mobile.palette_hint', {
          defaultValue: 'Tap a component to drop it onto the canvas.',
        })}
      </p>
      <div className="space-y-3">
        {PALETTE_GROUPS.map((group) => (
          <section key={group.category}>
            <h3 className="font-sans text-[10px] font-medium uppercase tracking-wide text-tactical-dim mb-1.5">
              {t(`editor.palette.${group.category}`)}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {group.items.map((item) => {
                const entry = NODE_CATALOG[item.kind];
                const Icon = iconFor(item);
                const name = itemName(item);
                return (
                  <button
                    key={paletteKey(item)}
                    type="button"
                    onClick={() => onAdd(item)}
                    title={t(itemDescriptionKey(item))}
                    className={`min-h-[52px] px-3 py-2 rounded-lg bg-slate-50 dark:bg-tactical-raised active:bg-slate-100 dark:active:bg-tactical-line border-l-2 ${entry.accent} font-sans text-xs text-slate-700 dark:text-tactical-text flex items-center gap-2 text-left transition-colors`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t(name.key, { defaultValue: name.defaultValue })}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
