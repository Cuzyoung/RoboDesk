import { useEffect, useRef } from "react";
import { Transformer } from "markmap-lib";
import { Markmap } from "markmap-view";
import { Download, Maximize2, Sparkles } from "lucide-react";

const transformer = new Transformer();

interface Props {
  markdown: string;
  title?: string;
  onGenerateFromChat?: () => void;
}

export function MindMapCanvas({ markdown, title, onGenerateFromChat }: Props) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mmRef = useRef<Markmap | null>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const { root } = transformer.transform(markdown || "# Empty");
    if (!mmRef.current) {
      mmRef.current = Markmap.create(svg, { duration: 250, maxWidth: 300, spacingHorizontal: 72, paddingX: 14 }, root);
    } else {
      mmRef.current.setData(root);
    }
    setTimeout(() => mmRef.current?.fit(), 60);
  }, [markdown]);

  const exportSvg = () => {
    if (!svgRef.current) return;
    const blob = new Blob([svgRef.current.outerHTML], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "robodesk-mindmap").replace(/\s+/g, "_")}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
        <span className="text-sm font-medium text-zinc-200">{title || "Interactive Mind Map"} <span className="text-xs text-zinc-400">(scroll to zoom · drag to pan · click to collapse)</span></span>
        <div className="flex items-center gap-2">
          {onGenerateFromChat && (
            <button
              onClick={onGenerateFromChat}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/30"
            >
              <Sparkles className="h-3.5 w-3.5" /> Summarize Chat
            </button>
          )}
          <button
            onClick={() => mmRef.current?.fit()}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Maximize2 className="h-3.5 w-3.5" /> Fit View
          </button>
          <button
            onClick={exportSvg}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" /> Export SVG
          </button>
        </div>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <svg ref={svgRef} className="h-full w-full text-zinc-100 [&_text]:fill-zinc-100" />
      </div>
    </div>
  );
}
