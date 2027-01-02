import { truncate } from "@/lib/text/truncate";
import { arrowEnds, type Board, type Item } from "@/lib/whiteboard/board";

/** WHAT IS ON A WHITEBOARD, DRAWN: under the hand in components/whiteboard/whiteboard-shell.tsx, and as it is for a team that looks at it (components/team/team-item-view.tsx). Colours are the theme's chart shades. */
export const SHADE = ["rgb(var(--chart-1))", "rgb(var(--chart-2))", "rgb(var(--chart-4))", "rgb(var(--chart-3))", "rgb(var(--chart-5))"];
const INK = "rgb(var(--foreground))";
const PAPER = "rgb(var(--background))";
const NOBODY: ReadonlyMap<string, string> = new Map();

/** The arrows under the boxes. `others`: by the id of a thing, the names of who else has it in hand (components/team/team-board.tsx). */
export function BoardItems({ items, selected = [], others = NOBODY }: { items: readonly Item[]; selected?: readonly string[]; others?: ReadonlyMap<string, string> }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <>
      <defs>
        <marker id="wb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill={INK} />
        </marker>
      </defs>
      {items.filter((i) => i.kind === "arrow").map((a) => {
        const from = byId.get(a.from ?? ""), to = byId.get(a.to ?? "");
        if (!from || !to) return null;
        const { x1, y1, x2, y2 } = arrowEnds(from, to);
        return (
          <g key={a.id} data-item={a.id}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={selected.includes(a.id) ? INK : SHADE[1]} strokeWidth={selected.includes(a.id) ? 2.5 : 1.8} markerEnd="url(#wb-arrow)" />
            {a.text ? (
              <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" fontSize={12} fill={INK} paintOrder="stroke" stroke={PAPER} strokeWidth={4}>
                {a.text}
              </text>
            ) : null}
          </g>
        );
      })}
      {items.filter((i) => i.kind !== "arrow").map((i) => (
        <Shape key={i.id} item={i} selected={selected.includes(i.id)} other={others.get(i.id)} />
      ))}
    </>
  );
}

/** The whole of it in one frame, as wide as where it stands. */
export function BoardPicture({ board, label }: { board: Board; label: string }) {
  const boxes = board.items.filter((i) => i.kind !== "arrow");
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((i) => i.x)) - 40, y = Math.min(...boxes.map((i) => i.y)) - 40, w = Math.max(...boxes.map((i) => i.x + i.w)) + 40 - x, h = Math.max(...boxes.map((i) => i.y + i.h)) + 40 - y;
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={label} fontFamily="system-ui, -apple-system, Segoe UI, sans-serif" data-testid="board-picture" className="h-auto max-h-[75vh] w-full rounded-card bg-panel">
      <BoardItems items={board.items} />
    </svg>
  );
}

function Shape({ item: i, selected, other }: { item: Item; selected: boolean; other?: string }) {
  const shade = SHADE[i.tone % SHADE.length];
  const common = { stroke: shade, strokeWidth: selected ? 3 : 1.6 };
  const fill = i.kind === "note" ? shade : PAPER;
  const lines = wrap(i.text, i.w, i.kind === "text" ? 16 : 13);
  return (
    <g data-item={i.id} style={{ cursor: "move" }}>
      {i.kind === "rect" || i.kind === "note" ? (
        <rect x={i.x} y={i.y} width={i.w} height={i.h} rx={i.kind === "note" ? 4 : 10} fill={fill} fillOpacity={i.kind === "note" ? 0.22 : 1} {...common} />
      ) : i.kind === "ellipse" ? (
        <ellipse cx={i.x + i.w / 2} cy={i.y + i.h / 2} rx={i.w / 2} ry={i.h / 2} fill={fill} {...common} />
      ) : i.kind === "diamond" ? (
        <polygon points={`${i.x + i.w / 2},${i.y} ${i.x + i.w},${i.y + i.h / 2} ${i.x + i.w / 2},${i.y + i.h} ${i.x},${i.y + i.h / 2}`} fill={fill} {...common} />
      ) : (
        <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="transparent" stroke={selected ? shade : "transparent"} strokeDasharray="4 4" />
      )}
      <text x={i.x + i.w / 2} y={i.y + i.h / 2 - ((lines.length - 1) * (i.kind === "text" ? 20 : 16)) / 2} textAnchor="middle" dominantBaseline="central" fontSize={i.kind === "text" ? 16 : 13} fontWeight={i.kind === "text" ? 600 : 400} fill={INK}>
        {lines.map((l, n) => (
          <tspan key={n} x={i.x + i.w / 2} dy={n === 0 ? 0 : i.kind === "text" ? 20 : 16}>
            {l}
          </tspan>
        ))}
      </text>
      {selected ? <rect data-selection x={i.x - 5} y={i.y - 5} width={i.w + 10} height={i.h + 10} rx={8} fill="none" stroke={INK} strokeDasharray="5 4" strokeWidth={1.2} /> : null}
      {other ? (
        <g data-selection data-testid="whiteboard-other">
          <rect x={i.x - 8} y={i.y - 8} width={i.w + 16} height={i.h + 16} rx={10} fill="none" stroke={SHADE[1]} strokeDasharray="2 4" strokeWidth={2} />
          <text x={i.x - 6} y={i.y - 14} fontSize={12} fontWeight={600} fill={INK} paintOrder="stroke" stroke={PAPER} strokeWidth={4}>{other}</text>
        </g>
      ) : null}
    </g>
  );
}

/** A label broken into lines that fit the box, about 0.56 of the font size per character; at most four lines. */
function wrap(text: string, width: number, size: number): string[] {
  const per = Math.max(6, Math.floor((width - 16) / (size * 0.56)));
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if ((line + " " + word).trim().length > per && line) {
      out.push(line);
      line = word;
    } else line = (line + " " + word).trim();
  }
  if (line) out.push(line);
  if (out.length <= 4) return out;
  const [first, second, third] = out;
  return [first, second, third, truncate(out.slice(3).join(" "), per)];
}
