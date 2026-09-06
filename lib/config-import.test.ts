import { describe, expect, it } from "vitest";
import { detectFormat, looksSecret, parseConfigFile, toEnvKey } from "./config-import";

describe("detectFormat", () => {
  it("reads the extension first", () => {
    expect(detectFormat("application.properties", "a=b")).toBe("properties");
    expect(detectFormat("application.yml", "a: b")).toBe("yaml");
    expect(detectFormat("appsettings.json", "{}")).toBe("json");
    expect(detectFormat(".env.production", "A=1")).toBe("dotenv");
  });

  it("falls back to the content's shape when the name says nothing", () => {
    expect(detectFormat("pasted", '{"a":1}')).toBe("json");
    expect(detectFormat("pasted", "spring:\n  datasource:\n")).toBe("yaml");
    expect(detectFormat("pasted", "export API_URL=https://x")).toBe("dotenv");
  });
});

describe("dotenv", () => {
  it("reads comments, export prefixes and quotes", () => {
    const { entries, warnings } = parseConfigFile(
      ".env",
      [
        "# a comment",
        "",
        "export API_URL=https://api.example.com # trailing",
        "DB_PASSWORD='p@ss word'",
        'JWT_SECRET="line1\\nline2"',
        "PLAIN=42",
      ].join("\n"),
    );
    expect(warnings).toEqual([]);
    expect(entries.map((e) => [e.key, e.value])).toEqual([
      ["API_URL", "https://api.example.com"],
      ["DB_PASSWORD", "p@ss word"],
      ["JWT_SECRET", "line1\nline2"],
      ["PLAIN", "42"],
    ]);
  });

  it("keeps a `#` that is inside a quoted value", () => {
    const { entries } = parseConfigFile(".env", 'TOKEN="abc#def"');
    expect(entries[0]!.value).toBe("abc#def");
  });

  it("names the line it refused instead of guessing", () => {
    const { entries, warnings } = parseConfigFile(".env", "GOOD=1\nnot a variable\n2BAD=x");
    expect(entries.map((e) => e.key)).toEqual(["GOOD"]);
    expect(warnings).toHaveLength(2);
  });
});

describe("application.properties", () => {
  it("maps dotted keys onto relaxed-binding env names", () => {
    const { entries } = parseConfigFile(
      "application.properties",
      [
        "# Spring",
        "spring.datasource.url=jdbc:postgresql://localhost:5432/app",
        "spring.datasource.password : s3cret",
        "server.port 8080",
        "spring.jpa.hibernate.ddl-auto=validate",
      ].join("\n"),
    );
    expect(entries.map((e) => [e.sourceKey, e.key, e.value])).toEqual([
      ["spring.datasource.url", "SPRING_DATASOURCE_URL", "jdbc:postgresql://localhost:5432/app"],
      ["spring.datasource.password", "SPRING_DATASOURCE_PASSWORD", "s3cret"],
      ["server.port", "SERVER_PORT", "8080"],
      ["spring.jpa.hibernate.ddl-auto", "SPRING_JPA_HIBERNATE_DDL_AUTO", "validate"],
    ]);
  });

  it("folds a backslash continuation into one record", () => {
    const { entries } = parseConfigFile(
      "application.properties",
      "app.message=hello \\\n  world",
    );
    expect(entries[0]!.value).toBe("hello world");
  });

  it("unescapes \\uXXXX and escaped separators", () => {
    const { entries } = parseConfigFile("application.properties", "a.b=x\\=y\\u0021");
    expect(entries[0]!.value).toBe("x=y!");
  });
});

describe("application.yml", () => {
  it("flattens nested maps to dotted paths", () => {
    const { entries } = parseConfigFile(
      "application.yml",
      [
        "spring:",
        "  datasource:",
        "    url: jdbc:mysql://db:3306/app",
        "    username: root",
        '    password: "hunter2"',
        "server:",
        "  port: 8080 # inline comment",
      ].join("\n"),
    );
    expect(entries.map((e) => [e.key, e.value])).toEqual([
      ["SPRING_DATASOURCE_URL", "jdbc:mysql://db:3306/app"],
      ["SPRING_DATASOURCE_USERNAME", "root"],
      ["SPRING_DATASOURCE_PASSWORD", "hunter2"],
      ["SERVER_PORT", "8080"],
    ]);
  });

  it("refuses lists and block scalars rather than mangling them", () => {
    const { entries, warnings } = parseConfigFile(
      "application.yml",
      [
        "app:",
        "  hosts:",
        "    - one",
        "    - two",
        "  banner: |",
        "    multi",
        "    line",
        "  ok: yes",
      ].join("\n"),
    );
    expect(entries.map((e) => e.key)).toEqual(["APP_OK"]);
    expect(warnings.length).toBe(3);
  });
});

describe("json", () => {
  it("flattens objects and indexes scalar arrays", () => {
    const { entries } = parseConfigFile(
      "appsettings.json",
      JSON.stringify({
        ConnectionStrings: { Default: "Server=db;Password=x" },
        Logging: { LogLevel: { Default: "Information" } },
        AllowedHosts: ["a", "b"],
      }),
    );
    expect(entries.map((e) => e.key)).toEqual([
      "CONNECTIONSTRINGS_DEFAULT",
      "LOGGING_LOGLEVEL_DEFAULT",
      "ALLOWEDHOSTS_0",
      "ALLOWEDHOSTS_1",
    ]);
  });

  it("reports invalid JSON instead of throwing", () => {
    const { entries, warnings } = parseConfigFile("appsettings.json", "{ nope");
    expect(entries).toEqual([]);
    expect(warnings[0]).toContain("Not valid JSON");
  });
});

describe("secret heuristic", () => {
  it("flags credential-shaped names", () => {
    expect(looksSecret("DB_PASSWORD")).toBe(true);
    expect(looksSecret("spring.datasource.password")).toBe(true);
    expect(looksSecret("STRIPE_API_KEY")).toBe(true);
    expect(looksSecret("SERVER_PORT")).toBe(false);
  });

  it("flags a URI carrying an inline password whatever it is called", () => {
    expect(looksSecret("DATABASE_URL", "postgres://user:pw@host:5432/db")).toBe(true);
    expect(looksSecret("API_URL", "https://api.example.com")).toBe(false);
  });
});

describe("toEnvKey", () => {
  it("normalises dots, dashes and leading digits", () => {
    expect(toEnvKey("spring.jpa.ddl-auto")).toBe("SPRING_JPA_DDL_AUTO");
    expect(toEnvKey("2fa.enabled")).toBe("_2FA_ENABLED");
  });
});

describe("duplicates", () => {
  it("keeps the last definition, the way the runtimes do", () => {
    const { entries } = parseConfigFile(".env", "A=1\nA=2");
    expect(entries).toHaveLength(1);
    expect(entries[0]!.value).toBe("2");
  });
});
