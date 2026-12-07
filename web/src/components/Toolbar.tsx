import type { ReactNode } from "react";
import type { Tool } from "../canvas/InkSurface";
import { fromBoards } from "../copy/practice";
import "./Toolbar.css";

/**
 * Board: Practice, the column of tools at the top left of the paper. The
 * icons are the board's own drawings.
 *
 * The board has a fifth button, "=", for the calculator's grey results. The
 * calculator is not part of the first milestone, so the button is left out.
 */

const icons: Record<Tool | "undo", ReactNode> = {
  pen: <path d="M4 20l4-1L19 8l-3-3L5 16l-1 4z" />,
  eraser: (
    <>
      <path d="M8 19l-4-4L14 5l6 6-8 8H8z" />
      <path d="M12 19h8" />
    </>
  ),
  select: <rect x="4" y="5" width="16" height="14" rx="3" strokeDasharray="3 3" />,
  undo: (
    <>
      <path d="M8 7L4 11l4 4" />
      <path d="M4 11h10a5 5 0 010 10h-2" />
    </>
  ),
};

function Icon({ name }: { name: Tool | "undo" }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  );
}

export function Toolbar(props: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  onUndo: () => void;
  canUndo: boolean;
  /**
   * "Type only" is on: the Pen tool draws nothing, so its button is not
   * shown as pressed. Pressing it turns the pen back on.
   */
  penOff?: boolean;
}) {
  const tools: Tool[] = ["pen", "eraser", "select"];
  return (
    <div className="toolbar" role="toolbar" aria-label={fromBoards.toolbarLabel}>
      {tools.map((tool) => (
        <button
          key={tool}
          type="button"
          className="toolbar-button"
          aria-label={fromBoards.tools[tool].name}
          aria-pressed={props.tool === tool && !(tool === "pen" && props.penOff)}
          onClick={() => props.onTool(tool)}
        >
          <Icon name={tool} />
        </button>
      ))}
      <button
        type="button"
        className="toolbar-button"
        aria-label={fromBoards.tools.undo.name}
        disabled={!props.canUndo}
        onClick={props.onUndo}
      >
        <Icon name="undo" />
      </button>
    </div>
  );
}
