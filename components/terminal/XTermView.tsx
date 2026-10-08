"use client";

// A real terminal emulator (xterm.js) shared by every shell surface: the node
// terminal, the k8s cluster shell, anything else that ends up bridging a pty.
//
// The <pre> this replaces could not decode what a pty actually sends — cursor
// addressing, alternate screen, colour, line wrap — so curses programs (vim,
// htop, less, top) painted escape sequences as text. xterm.js decodes them, so
// the browser view matches what the same shell looks like over ssh.
//
// xterm touches `window` at construction, and it measures the container to work
// out cols/rows, so it is loaded and instantiated inside an effect rather than
// imported at module scope.

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";

import "@xterm/xterm/css/xterm.css";

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface XTermHandle {
  /** Write pty output. Buffered if the emulator has not mounted yet. */
  write(data: string): void;
  /** Wipe the screen and the scrollback — used on reconnect. */
  reset(): void;
  focus(): void;
  /** Current geometry, already fitted to the container. */
  size(): TerminalSize;
}

export interface XTermViewProps {
  /** Keystrokes and paste, already encoded the way a pty expects them. */
  onData?: (data: string) => void;
  /** Fires when the container resize changes cols/rows — forward as a resize frame. */
  onResize?: (size: TerminalSize) => void;
  className?: string;
}

// Concrete colours: the canvas renderer cannot resolve CSS variables, so the
// palette lives here and mirrors the app's dark theme.
// Mock-frame palette (STYLING_WEB.md §2): card surface, muted text, blue
// cursor, and the ANSI colours mapped onto the five status tones.
const THEME = {
  background: "#0D0F12",
  foreground: "#A1A7B3",
  cursor: "#4C8DFF",
  cursorAccent: "#0D0F12",
  selectionBackground: "#4C8DFF40",
  black: "#1B1F26",
  red: "#FB7185",
  green: "#22C55E",
  yellow: "#FACC15",
  blue: "#4C8DFF",
  magenta: "#A78BFA",
  cyan: "#22D3EE",
  white: "#A1A7B3",
  brightBlack: "#818894",
  brightRed: "#FDA4AF",
  brightGreen: "#4ADE80",
  brightYellow: "#FDE047",
  brightBlue: "#93C5FD",
  brightMagenta: "#C4B5FD",
  brightCyan: "#67E8F9",
  brightWhite: "#F4F5F7",
} as const;

export const XTermView = forwardRef<XTermHandle, XTermViewProps>(function XTermView(
  { onData, onResize, className },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const pendingRef = useRef<string[]>([]);
  const sizeRef = useRef<TerminalSize>({ cols: 80, rows: 24 });

  // handlers live in refs so a re-render never tears down the emulator
  const onDataRef = useRef(onData);
  const onResizeRef = useRef(onResize);
  onDataRef.current = onData;
  onResizeRef.current = onResize;

  useEffect(() => {
    let disposed = false;
    let term: Terminal | null = null;
    let observer: ResizeObserver | null = null;

    void (async () => {
      const [{ Terminal: Xterm }, { FitAddon: Fit }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-web-links"),
      ]);
      if (disposed || !containerRef.current) return;

      term = new Xterm({
        fontFamily:
          'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
        fontSize: 12,
        lineHeight: 1.2,
        cursorBlink: true,
        convertEol: false,
        scrollback: 5_000,
        theme: THEME,
      });
      const fit = new Fit();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.open(containerRef.current);
      try {
        fit.fit();
      } catch {
        /* container not laid out yet — the observer below fits on the first frame */
      }

      term.onData((data) => onDataRef.current?.(data));
      term.onResize(({ cols, rows }) => {
        sizeRef.current = { cols, rows };
        onResizeRef.current?.({ cols, rows });
      });

      // the drawer, the window and the right panel all change this box
      observer = new ResizeObserver(() => {
        try {
          fit.fit();
        } catch {
          /* zero-sized while hidden — nothing to fit */
        }
      });
      observer.observe(containerRef.current);

      termRef.current = term;
      fitRef.current = fit;
      sizeRef.current = { cols: term.cols, rows: term.rows };
      for (const chunk of pendingRef.current) term.write(chunk);
      pendingRef.current = [];
    })();

    return () => {
      disposed = true;
      observer?.disconnect();
      termRef.current = null;
      fitRef.current = null;
      term?.dispose();
    };
  }, []);

  const write = useCallback((data: string) => {
    const term = termRef.current;
    if (!term) {
      // bounded: output that arrives before mount must not grow without limit
      pendingRef.current.push(data);
      if (pendingRef.current.length > 500) pendingRef.current.shift();
      return;
    }
    term.write(data);
  }, []);

  useImperativeHandle(
    ref,
    (): XTermHandle => ({
      write,
      reset: () => {
        pendingRef.current = [];
        termRef.current?.reset();
      },
      focus: () => termRef.current?.focus(),
      size: () => {
        const fit = fitRef.current;
        const proposed = fit?.proposeDimensions();
        if (proposed?.cols && proposed?.rows) {
          sizeRef.current = { cols: proposed.cols, rows: proposed.rows };
        }
        return sizeRef.current;
      },
    }),
    [write],
  );

  return (
    <div
      ref={containerRef}
      className={
        className ??
        "h-72 overflow-hidden rounded-lg border border-border/60 bg-[#0D0F12] p-2"
      }
    />
  );
});
