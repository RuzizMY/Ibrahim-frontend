import type { BeforeMount } from "@monaco-editor/react";

/**
 * Monaco theme matching the mock-frame palette (STYLING_WEB.md §5.8):
 * keywords blue, types orange, strings ok-green, everything else muted gray on the card
 * surface. Pass `beforeMount={defineIbrahimTheme}` and `theme={IBRAHIM_MONACO_THEME}`.
 */
export const IBRAHIM_MONACO_THEME = "ibrahim-dark";

export const defineIbrahimTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme(IBRAHIM_MONACO_THEME, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "", foreground: "A1A7B3" },
      { token: "keyword", foreground: "6E7BE0" },
      { token: "keyword.json", foreground: "6E7BE0" },
      { token: "type", foreground: "FB923C" },
      { token: "string", foreground: "3DD68C" },
      { token: "string.key.json", foreground: "F4F5F7" },
      { token: "string.value.json", foreground: "3DD68C" },
      { token: "number", foreground: "F4F5F7" },
      { token: "comment", foreground: "818894", fontStyle: "italic" },
      { token: "delimiter", foreground: "818894" },
      { token: "operator", foreground: "818894" },
    ],
    colors: {
      "editor.background": "#12131C",
      "editor.foreground": "#A1A7B3",
      "editor.lineHighlightBackground": "#181A24",
      "editor.lineHighlightBorder": "#181A24",
      "editorLineNumber.foreground": "#81889499",
      "editorLineNumber.activeForeground": "#A1A7B3",
      "editorGutter.background": "#12131C",
      "editor.selectionBackground": "#6E7BE040",
      "editor.inactiveSelectionBackground": "#6E7BE020",
      "editorCursor.foreground": "#6E7BE0",
      "editorIndentGuide.background1": "#FFFFFF0A",
      "editorIndentGuide.activeBackground1": "#FFFFFF24",
      "editorWidget.background": "#181A24",
      "editorWidget.border": "#FFFFFF14",
      "editorSuggestWidget.background": "#181A24",
      "editorSuggestWidget.border": "#FFFFFF14",
      "editorSuggestWidget.selectedBackground": "#1F2230",
      "scrollbarSlider.background": "#FFFFFF14",
      "scrollbarSlider.hoverBackground": "#FFFFFF24",
    },
  });
};
