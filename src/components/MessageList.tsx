import { AlertTriangle, Info, XCircle } from "lucide-react";
import type { QueryMessage } from "../types";

interface MessageListProps {
  messages: QueryMessage[];
  onJumpToLine: (lineNumber: number) => void;
}

/** Server messages, one per line. Errors and warnings with a line number jump to it in the editor. */
export function MessageList({ messages, onJumpToLine }: MessageListProps) {
  return messages.map((msg, i) => {
    const Icon =
      msg.severity === "error"
        ? XCircle
        : msg.severity === "warning"
          ? AlertTriangle
          : Info;
    const color =
      msg.severity === "error"
        ? "text-red-300"
        : msg.severity === "warning"
          ? "text-amber-300"
          : "text-ink-200";
    const isJumpable =
      msg.lineNumber != null &&
      msg.lineNumber > 0 &&
      msg.severity !== "info";

    return (
      <div
        key={i}
        onClick={
          isJumpable
            ? () => onJumpToLine(msg.lineNumber!)
            : undefined
        }
        title={
          isJumpable
            ? `Click to jump to line ${msg.lineNumber} in editor`
            : undefined
        }
        className={`flex items-start gap-2 rounded px-1.5 py-0.5 ${color} ${
          isJumpable
            ? "cursor-pointer hover:bg-surface-850 transition-colors"
            : ""
        }`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-80" />
        <span className="whitespace-pre-wrap break-words flex-1">
          {msg.text}
        </span>
        {isJumpable && (
          <span className="px-1.5 py-0.2 rounded bg-red-500/15 border border-red-500/30 text-[10px] text-red-300 shrink-0">
            Line {msg.lineNumber} ↗
          </span>
        )}
      </div>
    );
  });
}
