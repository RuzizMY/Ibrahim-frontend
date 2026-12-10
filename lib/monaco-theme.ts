import type { BeforeMount } from "@monaco-editor/react";

/**
 * Monaco theme matching the mock-frame palette (STYLING.md §5.8):
 * keywords blue, types orange, strings ok-green, everything else muted gray on the card
 * surface. Pass `beforeMount={defineIbrahimTheme}` and `theme={IBRAHIM_MONACO_THEME}`.
 */
export const IBRAHIM_MONACO_THEME = "ibrahim-dark";

export const defineIbrahimTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme(IBRAHIM_MONACO_THEME, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "", foreground: "A1A1A1" },
      { token: "keyword", foreground: "60A5FA" },
      { token: "keyword.json", foreground: "60A5FA" },
      { token: "type", foreground: "FB923C" },
      { token: "string", foreground: "34D399" },
      { token: "string.key.json", foreground: "FAFAFA" },
      { token: "string.value.json", foreground: "34D399" },
      { token: "number", foreground: "FAFAFA" },
      { token: "comment", foreground: "8A8A8A", fontStyle: "italic" },
      { token: "delimiter", foreground: "8A8A8A" },
      { token: "operator", foreground: "8A8A8A" },
    ],
    colors: {
      "editor.background": "#181f38",
      "editor.foreground": "#A1A1A1",
      "editor.lineHighlightBackground": "#252c45",
      "editor.lineHighlightBorder": "#252c45",
      "editorLineNumber.foreground": "#8A8A8A99",
      "editorLineNumber.activeForeground": "#A1A1A1",
      "editorGutter.background": "#181f38",
      "editor.selectionBackground": "#60A5FA40",
      "editor.inactiveSelectionBackground": "#60A5FA20",
      "editorCursor.foreground": "#60A5FA",
      "editorIndentGuide.background1": "#FFFFFF0A",
      "editorIndentGuide.activeBackground1": "#FFFFFF24",
      "editorWidget.background": "#252c45",
      "editorWidget.border": "#FFFFFF14",
      "editorSuggestWidget.background": "#252c45",
      "editorSuggestWidget.border": "#FFFFFF14",
      "editorSuggestWidget.selectedBackground": "#2c3350",
      "scrollbarSlider.background": "#FFFFFF14",
      "scrollbarSlider.hoverBackground": "#FFFFFF24",
    },
  });
};
