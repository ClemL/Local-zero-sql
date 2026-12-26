import { Command, FolderOpen, History, Keyboard, PanelLeft, Save, type LucideIcon } from "lucide-react";

export interface RailItem {
  label: string;
  title: string;
  Icon: LucideIcon;
  on?: boolean;
  onClick: () => void;
}

export const RAIL_ICONS = { objects: PanelLeft, open: FolderOpen, save: Save, snippets: Command, history: History, keys: Keyboard };

/** The Side by side layout's narrow column of buttons; it takes the place of the connection bar's file group. */
export function SideRail({ items }: { items: RailItem[] }) {
  return (
    <nav aria-label="Panels and files" className="w-14 shrink-0 py-1.5 flex flex-col items-center gap-1 bg-surface-900 border-r border-border-subtle select-none">
      {items.map(({ label, title, Icon, on, onClick }) => (
        <button
          key={label}
          type="button"
          title={title}
          aria-pressed={on}
          onClick={onClick}
          className={`w-12 py-1.5 flex flex-col items-center gap-0.5 rounded text-[10px] ${
            on ? "bg-sky-500/15 text-sky-300" : "text-ink-300 hover:bg-surface-800 hover:text-ink-50"
          }`}
        >
          <Icon className="w-4 h-4" />
          {label}
        </button>
      ))}
    </nav>
  );
}
