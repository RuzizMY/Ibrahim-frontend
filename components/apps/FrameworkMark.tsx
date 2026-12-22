// The framework an application is built with, as its own logo.
//
// Brand marks are the ONE exception to "Lucide only" (CLAUDE.md): a reader
// recognises the Next.js or Django mark faster than they read the word, and
// Lucide deliberately ships no brand icons. They come from `simple-icons`
// (CC0), imported by name so only the marks listed here reach the bundle.
//
// The logo's own colour is identity, not state — but a mark whose colour would
// vanish on the surface (Next.js and Rust are black, Django near-black) is
// drawn in the text colour instead, so every mark reads in both themes.

import {
  siAngular,
  siApachemaven,
  siAstro,
  siBun,
  siDeno,
  siDjango,
  siDocker,
  siDotnet,
  siElixir,
  siExpress,
  siFastapi,
  siFastify,
  siFlask,
  siGatsby,
  siGo,
  siGradle,
  siHono,
  siHtml5,
  siKoa,
  siKotlin,
  siLaravel,
  siNestjs,
  siNextdotjs,
  siNodedotjs,
  siNuxt,
  siOpenjdk,
  siPhp,
  siPython,
  siQuarkus,
  siReact,
  siRemix,
  siRuby,
  siRubyonrails,
  siRust,
  siSolid,
  siSpringboot,
  siSvelte,
  siSymfony,
  siVite,
  siVuedotjs,
  siWordpress,
  type SimpleIcon,
} from "simple-icons";
import { cn } from "@/lib/utils";

interface Mark {
  icon: SimpleIcon;
  /** the name a reader knows it by */
  name: string;
}

/**
 * Keyed by what the backend's detection emits (`detect.ts` rule ids), by the
 * dependency names `frameworkLabel` carries (`fastify`, `hono`), and by the
 * language as the last resort.
 */
const MARKS: Record<string, Mark> = {
  nextjs: { icon: siNextdotjs, name: "Next.js" },
  next: { icon: siNextdotjs, name: "Next.js" },
  nuxt: { icon: siNuxt, name: "Nuxt" },
  remix: { icon: siRemix, name: "Remix" },
  astro: { icon: siAstro, name: "Astro" },
  sveltekit: { icon: siSvelte, name: "SvelteKit" },
  svelte: { icon: siSvelte, name: "Svelte" },
  angular: { icon: siAngular, name: "Angular" },
  vite: { icon: siVite, name: "Vite" },
  cra: { icon: siReact, name: "React" },
  react: { icon: siReact, name: "React" },
  vue: { icon: siVuedotjs, name: "Vue" },
  solid: { icon: siSolid, name: "Solid" },
  gatsby: { icon: siGatsby, name: "Gatsby" },
  nestjs: { icon: siNestjs, name: "NestJS" },
  express: { icon: siExpress, name: "Express" },
  fastify: { icon: siFastify, name: "Fastify" },
  hono: { icon: siHono, name: "Hono" },
  koa: { icon: siKoa, name: "Koa" },
  node: { icon: siNodedotjs, name: "Node.js" },
  bun: { icon: siBun, name: "Bun" },
  deno: { icon: siDeno, name: "Deno" },
  django: { icon: siDjango, name: "Django" },
  fastapi: { icon: siFastapi, name: "FastAPI" },
  flask: { icon: siFlask, name: "Flask" },
  litestar: { icon: siPython, name: "Litestar" },
  python: { icon: siPython, name: "Python" },
  rails: { icon: siRubyonrails, name: "Rails" },
  ruby: { icon: siRuby, name: "Ruby" },
  laravel: { icon: siLaravel, name: "Laravel" },
  symfony: { icon: siSymfony, name: "Symfony" },
  wordpress: { icon: siWordpress, name: "WordPress" },
  php: { icon: siPhp, name: "PHP" },
  go: { icon: siGo, name: "Go" },
  rust: { icon: siRust, name: "Rust" },
  "spring-boot-maven": { icon: siSpringboot, name: "Spring Boot" },
  "spring-boot-gradle": { icon: siSpringboot, name: "Spring Boot" },
  "spring-boot": { icon: siSpringboot, name: "Spring Boot" },
  "quarkus-maven": { icon: siQuarkus, name: "Quarkus" },
  "quarkus-gradle": { icon: siQuarkus, name: "Quarkus" },
  quarkus: { icon: siQuarkus, name: "Quarkus" },
  maven: { icon: siApachemaven, name: "Maven" },
  gradle: { icon: siGradle, name: "Gradle" },
  java: { icon: siOpenjdk, name: "Java" },
  kotlin: { icon: siKotlin, name: "Kotlin" },
  dotnet: { icon: siDotnet, name: ".NET" },
  elixir: { icon: siElixir, name: "Elixir" },
  static: { icon: siHtml5, name: "Static site" },
  docker: { icon: siDocker, name: "Docker image" },
};

const norm = (v: string) => v.trim().toLowerCase().replace(/\.js$/, "js").replace(/[\s_]+/g, "-");

/** Relative luminance of a `RRGGBB` hex — to tell a mark that would vanish. */
function luminance(hex: string): number {
  const ch = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export interface FrameworkSource {
  kind?: string | null;
  config?: { image?: string | null } | null;
  repo?: { framework: string | null } | null;
  detected?: { framework?: string | null; frameworkLabel?: string | null; language?: string | null } | null;
}

/**
 * What an application is built with: the most specific thing known. The
 * dependency that matched (`fastify`) beats the rule (`node`), which beats the
 * language. A prebuilt image is a Docker image, whatever is inside it.
 */
export function frameworkOf(app: FrameworkSource): { key: string; name: string; mark: Mark | null } | null {
  if (app.config?.image) return { key: "docker", name: MARKS.docker!.name, mark: MARKS.docker! };
  const candidates = [app.detected?.frameworkLabel, app.detected?.framework, app.repo?.framework, app.detected?.language];
  let first: string | null = null;
  for (const c of candidates) {
    if (!c) continue;
    first ??= c;
    const mark = MARKS[norm(c)];
    if (mark) {
      // keep the more specific WORD when only the broader thing has a logo
      const specific = norm(first) !== norm(c) && !MARKS[norm(first)] ? first : mark.name;
      return { key: norm(c), name: specific, mark };
    }
  }
  return first ? { key: norm(first), name: first, mark: null } : null;
}

/** The logo alone. Renders nothing when the framework has no mark here. */
export function FrameworkMark({
  app,
  className,
}: {
  app: FrameworkSource;
  className?: string;
}) {
  const fw = frameworkOf(app);
  if (!fw?.mark) return null;
  const { icon } = fw.mark;
  const l = luminance(icon.hex);
  // too dark for the dark theme or too light for the light one → follow the text
  const fill = l < 0.12 || l > 0.85 ? "currentColor" : `#${icon.hex}`;
  return (
    <svg
      role="img"
      viewBox="0 0 24 24"
      aria-label={fw.mark.name}
      className={cn("size-4 shrink-0", className)}
      fill={fill}
    >
      <title>{fw.mark.name}</title>
      <path d={icon.path} />
    </svg>
  );
}

/** Logo + name on one line — `▲ Next.js`. The name alone when there is no logo. */
export function FrameworkLabel({ app, className }: { app: FrameworkSource; className?: string }) {
  const fw = frameworkOf(app);
  if (!fw) return null;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <FrameworkMark app={app} className="size-3.5" />
      <span className="truncate">{fw.name}</span>
    </span>
  );
}
