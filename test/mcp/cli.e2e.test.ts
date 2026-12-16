import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const fixture = resolve(here, "..", "fixtures", "lint-cli");
const cliPath = resolve(repoRoot, "dist", "mcp", "cli.js");

describe("iris-mcp stdio CLI (e2e)", () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: "node",
      args: [cliPath],
      cwd: fixture,
    });
    client = new Client({ name: "iris-e2e-client", version: "0.0.0" });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
  });

  test("lists lint_source via tools/list", async () => {
    const result = await client.listTools();
    const tool = result.tools.find((t) => t.name === "lint_source");
    expect(tool).toBeDefined();
  });

  test("lint_source returns the suggestion for the lint-cli fixture's salmon class", async () => {
    const result = await client.callTool({
      name: "lint_source",
      arguments: {
        source: '<div className="bg-[#fa8072]" />',
        filename: resolve(fixture, "Hero.tsx"),
      },
    });
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text;
    expect(text).toBeTruthy();
    const parsed = JSON.parse(text as string);
    expect(parsed.violations).toHaveLength(1);
    expect(parsed.violations[0].suggestion.replacement).toBe("bg-brand-salmon");
  });

  test("apply_fix never silently rewrites against the default theme for a malformed root", async () => {
    // Both projects define #fa8072 but give it different names.
    const other = resolve(here, "..", "fixtures", "v3-monorepo-preset");
    const fix = (args: { projectRoot?: unknown }) =>
      client.callTool({
        name: "apply_fix",
        arguments: { source: '<div className="bg-[#fa8072]" />', filename: "Hero.tsx", ...args },
      });
    const original = { source: '<div className="bg-brand-salmon" />', applied: 1 };
    const alternate = { source: '<div className="bg-accent" />', applied: 1 };
    expect((await fix({})).structuredContent).toMatchObject(original);
    expect((await fix({ projectRoot: other })).structuredContent).toMatchObject(alternate);
    const invalid = await fix({ projectRoot: { path: other } });
    expect(invalid.isError).toBe(true);
    expect(invalid.structuredContent).not.toHaveProperty("source");
    expect((await fix({ projectRoot: other })).structuredContent).toMatchObject(alternate);
    expect((await fix({})).structuredContent).toMatchObject(original);
  });

  test("lint_source returns isError when projectRoot has no Tailwind project", async () => {
    // Explicit projectRoot points the resolver at a directory without a
    // Tailwind config, so parseTheme throws and the server surfaces it.
    const result = await client.callTool({
      name: "lint_source",
      arguments: {
        source: '<div className="bg-[#fa8072]" />',
        filename: "Hero.tsx",
        projectRoot: here, // test/mcp — no tailwind.config or globals.css
      },
    });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text;
    expect(text).toMatch(/iris:|tailwind/i);
  });

  test("list_components is registered alongside lint_source", async () => {
    const result = await client.listTools();
    const tool = result.tools.find((t) => t.name === "list_components");
    expect(tool).toBeDefined();
    expect(tool?.inputSchema).toMatchObject({
      type: "object",
      properties: { projectRoot: expect.any(Object) },
    });
  });

  test("list_components returns shadcn-basic fixture components when projectRoot is set", async () => {
    const fixturePath = resolve(here, "..", "fixtures", "shadcn-basic");
    const result = await client.callTool({
      name: "list_components",
      arguments: { projectRoot: fixturePath },
    });
    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text;
    const parsed = JSON.parse(text as string) as {
      components: Array<{ name: string; importPath: string }>;
    };
    const names = parsed.components.map((c) => c.name).sort();
    expect(names).toEqual(["Button", "Card"]);
    const button = parsed.components.find((c) => c.name === "Button");
    expect(button?.importPath).toBe("@/components/ui/button");
  });
});
