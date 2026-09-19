"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import SpriteText from "three-spritetext";
import { Pill } from "@/components/ops";
import { useLayoutStore } from "@/lib/store";
import type { GraphMapping, VizDataset } from "@/lib/viz-types";
import { AlertCircle, Box, Loader2 } from "lucide-react";

const ForceGraph3D = dynamic(() => import("react-force-graph-3d"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-fg-subtle">
      <Loader2 className="size-4 animate-spin" />
    </div>
  ),
});

// ─── Graph derived from dataset rows: each row is one edge ──────────────────

interface DerivedNode {
  id: string;
  label: string;
  inDegree: number;
  outDegree: number;
  /** Sum of valueKey over touching edges, when a value column is mapped. */
  value: number;
}

interface DerivedEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  value: number;
}

function deriveGraph(dataset: VizDataset, mapping: GraphMapping) {
  const nodes = new Map<string, DerivedNode>();
  const edges: DerivedEdge[] = [];

  const touch = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, { id, label: id, inDegree: 0, outDegree: 0, value: 0 });
    return nodes.get(id)!;
  };

  dataset.rows.forEach((row, i) => {
    const src = String(row[mapping.sourceKey] ?? "").trim();
    const dst = String(row[mapping.targetKey] ?? "").trim();
    if (!src || !dst || src === dst) return;
    const value = mapping.valueKey ? Number(row[mapping.valueKey]) || 0 : 0;
    touch(src).outDegree++;
    touch(src).value += value;
    touch(dst).inDegree++;
    touch(dst).value += value;
    edges.push({
      id: `e-${i}`,
      source: src,
      target: dst,
      label: mapping.labelKey ? String(row[mapping.labelKey] ?? "") : undefined,
      value,
    });
  });

  return { nodes: [...nodes.values()], edges };
}

// ─── Theme colors for WebGL ─────────────────────────────────────────────────
// The 3D canvas can't consume CSS variables, so resolve them to hex at mount
// via a 2D canvas (fillStyle round-trips any CSS color to a serialized form).
// Node roles are categories, not states: they take the `--chart-*` slots, never
// a status tone. The literal fallbacks only apply if a token fails to resolve.

interface GraphPalette {
  root: string;
  leaf: string;
  mid: string;
  link: string;
  text: string;
  plate: string;
}

function resolveCssColor(value: string, fallback: string): string {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx || !value.trim()) return fallback;
  ctx.fillStyle = fallback;
  ctx.fillStyle = value.trim();
  return String(ctx.fillStyle);
}

function usePalette(): GraphPalette | null {
  const [palette, setPalette] = useState<GraphPalette | null>(null);
  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    const v = (name: string, fallback: string) =>
      resolveCssColor(style.getPropertyValue(name), fallback);
    setPalette({
      root: v("--chart-2", "#199e70"),
      leaf: v("--chart-3", "#c98500"),
      mid: v("--chart-1", "#3987e5"),
      link: v("--fg-subtle", "#818894"),
      text: v("--foreground", "#f4f5f7"),
      plate: v("--card", "#0d0f12"),
    });
  }, []);
  return palette;
}

// ─── Detail panel (interactive mode) ────────────────────────────────────────

function NodeDetail({ node, edges }: { node: DerivedNode; edges: DerivedEdge[] }) {
  const inbound = edges.filter((e) => e.target === node.id);
  const outbound = edges.filter((e) => e.source === node.id);
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2">
          <Box className="size-4 text-fg-subtle" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-foreground">{node.label}</p>
          <p className="text-[11px] text-fg-subtle">Graph node</p>
        </div>
      </div>
      <div className="flex items-center gap-2 border-b border-border pb-4">
        <Pill className="tabular-nums">{node.inDegree} upstream</Pill>
        <Pill className="tabular-nums">{node.outDegree} downstream</Pill>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground">
          Upstream <span className="tabular-nums text-[11px] font-normal text-fg-subtle">{inbound.length}</span>
        </p>
        {inbound.length === 0 && <p className="text-xs text-fg-subtle">No upstream nodes.</p>}
        {inbound.map((e) => (
          <div key={e.id} className="rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-xs">
            <span className="text-foreground">{e.source}</span>
            {e.label && <span className="ml-1 text-fg-subtle">· {e.label}</span>}
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground">
          Downstream <span className="tabular-nums text-[11px] font-normal text-fg-subtle">{outbound.length}</span>
        </p>
        {outbound.length === 0 && <p className="text-xs text-fg-subtle">No downstream nodes.</p>}
        {outbound.map((e) => (
          <div key={e.id} className="rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-xs">
            <span className="text-foreground">{e.target}</span>
            {e.label && <span className="ml-1 text-fg-subtle">· {e.label}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Renderer ───────────────────────────────────────────────────────────────

interface GraphRendererProps {
  dataset: VizDataset;
  mapping: GraphMapping;
  height?: number;
  /** Compact disables orbit/zoom and the click-to-detail panel (gallery cards). */
  compact?: boolean;
}

export function GraphRenderer({ dataset, mapping, height = 420, compact = false }: GraphRendererProps) {
  const { setRightPanel } = useLayoutStore();
  const palette = usePalette();

  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0].contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { nodes: derivedNodes, edges: derivedEdges } = useMemo(
    () => deriveGraph(dataset, mapping),
    [dataset, mapping]
  );

  const maxValue = useMemo(
    () => Math.max(...derivedEdges.map((e) => e.value), 1),
    [derivedEdges]
  );

  // force-graph mutates its input (source/target become node refs), so hand it copies.
  const graphData = useMemo(
    () => ({
      nodes: derivedNodes.map((n) => ({ ...n })),
      links: derivedEdges.map((e) => ({ ...e })),
    }),
    [derivedNodes, derivedEdges]
  );

  const nodeColor = useCallback(
    (n: DerivedNode) => {
      if (!palette) return "#818894";
      if (n.inDegree === 0) return palette.root;
      if (n.outDegree === 0) return palette.leaf;
      return palette.mid;
    },
    [palette]
  );

  const onNodeClick = useCallback(
    (node: { id?: string | number }) => {
      if (compact) return;
      const derived = derivedNodes.find((n) => n.id === node.id);
      if (derived) setRightPanel(derived.label, <NodeDetail node={derived} edges={derivedEdges} />);
    },
    [compact, derivedNodes, derivedEdges, setRightPanel]
  );

  if (derivedEdges.length === 0) {
    return (
      <div
        className="flex w-full flex-col items-center justify-center gap-2 text-fg-subtle"
        style={{ height }}
      >
        <AlertCircle className="size-5" />
        <p className="text-[13px] text-muted-foreground">No edges — pick source and target columns with linked values.</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="relative w-full overflow-hidden rounded-lg border border-border bg-card"
    >
      {width > 0 && palette && (
        <ForceGraph3D
          width={width}
          height={height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          showNavInfo={false}
          enableNavigationControls={!compact}
          enablePointerInteraction={!compact}
          warmupTicks={compact ? 60 : 0}
          cooldownTicks={compact ? 0 : undefined}
          // Nodes: sphere sized by summed edge weight, floating text label above.
          nodeVal={(n) => 1 + ((n as DerivedNode).value / (maxValue * 2)) * 6}
          nodeColor={(n) => nodeColor(n as DerivedNode)}
          nodeOpacity={0.9}
          nodeLabel={(n) => {
            const d = n as DerivedNode;
            return `<div style="font-size:11px"><b>${d.label}</b><br/>${d.inDegree} in · ${d.outDegree} out${
              mapping.valueKey ? ` · ${d.value.toLocaleString()}` : ""
            }</div>`;
          }}
          nodeThreeObjectExtend
          nodeThreeObject={(n: DerivedNode) => {
            const sprite = new SpriteText(n.label);
            sprite.color = palette.text;
            sprite.textHeight = compact ? 4 : 3.2;
            sprite.backgroundColor = palette.plate;
            sprite.padding = 1.5;
            sprite.borderRadius = 2;
            // Anchor below sprite so the text floats above the node sphere.
            // (three-spritetext's d.ts omits the inherited THREE.Sprite members.)
            (sprite as unknown as { center: { set: (x: number, y: number) => void } }).center.set(0.5, -0.6);
            return sprite;
          }}
          // Links: directed, width by weight, particles stream along heavy paths.
          linkColor={() => palette.link}
          linkOpacity={0.35}
          linkWidth={(l) =>
            mapping.valueKey ? 0.5 + ((l as DerivedEdge).value / maxValue) * 2.5 : 1
          }
          linkDirectionalArrowLength={3.5}
          linkDirectionalArrowRelPos={1}
          linkDirectionalParticles={(l) =>
            mapping.valueKey && (l as DerivedEdge).value >= maxValue * 0.6 ? 3 : 0
          }
          linkDirectionalParticleWidth={1.6}
          linkDirectionalParticleSpeed={0.008}
          linkLabel={(l) => {
            const e = l as DerivedEdge;
            const parts = [e.label, mapping.valueKey ? e.value.toLocaleString() : undefined].filter(Boolean);
            return parts.length > 0 ? `<div style="font-size:11px">${parts.join(" · ")}</div>` : "";
          }}
          onNodeClick={onNodeClick}
        />
      )}
      {!compact && (
        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-3 rounded-md border border-border bg-card/90 px-2 py-1 text-[11px] text-fg-subtle backdrop-blur-sm">
          {palette && (
            <>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: palette.root }} /> root
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: palette.mid }} /> intermediate
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: palette.leaf }} /> leaf
              </span>
            </>
          )}
          <span>drag to orbit · scroll to zoom · click node for detail</span>
        </div>
      )}
    </div>
  );
}
