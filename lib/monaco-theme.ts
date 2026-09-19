import type { BeforeMount } from "@monaco-editor/react";

/**
 * Monaco theme matching the mock-frame palette (STYLING_WEB.md §5.8):
 * keywords teal, strings ok-green, everything else muted gray on the card
 * surface. Pass `beforeMount={defineIbrahimTheme}` and `theme={IBRAHIM_MONACO_THEME}`.
 */
export const IBRAHIM_MONACO_THEME = "ibrahim-dark";

export const defineIbrahimTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme(IBRAHIM_MONACO_THEME, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "", foreground: "A1A7B3" },
      { token: "keyword", foreground: "2DD4BF" },
      { token: "keyword.json", foreground: "2DD4BF" },
      { token: "type", foreground: "2DD4BF" },
      { token: "string", foreground: "22C55E" },
      { token: "string.key.json", foreground: "F4F5F7" },
      { token: "string.value.json", foreground: "22C55E" },
      { token: "number", foreground: "F4F5F7" },
      { token: "comment", foreground: "818894", fontStyle: "italic" },
      { token: "delimiter", foreground: "818894" },
      { token: "operator", foreground: "818894" },
    ],
    colors: {
      "editor.background": "#0D0F12",
      "editor.foreground": "#A1A7B3",
      "editor.lineHighlightBackground": "#14171C",
      "editor.lineHighlightBorder": "#14171C",
      "editorLineNumber.foreground": "#81889499",
      "editorLineNumber.activeForeground": "#A1A7B3",
      "editorGutter.background": "#0D0F12",
      "editor.selectionBackground": "#2DD4BF40",
      "editor.inactiveSelectionBackground": "#2DD4BF20",
      "editorCursor.foreground": "#2DD4BF",
      "editorIndentGuide.background1": "#FFFFFF0A",
      "editorIndentGuide.activeBackground1": "#FFFFFF24",
      "editorWidget.background": "#14171C",
      "editorWidget.border": "#FFFFFF14",
      "editorSuggestWidget.background": "#14171C",
      "editorSuggestWidget.border": "#FFFFFF14",
      "editorSuggestWidget.selectedBackground": "#1B1F26",
      "scrollbarSlider.background": "#FFFFFF14",
      "scrollbarSlider.hoverBackground": "#FFFFFF24",
    },
  });
};
