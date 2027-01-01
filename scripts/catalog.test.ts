import { describe, expect, test } from "bun:test";
import { parseAntigravity, parseClaude, parseCodex, parseCommandTable, parseGrok, parseOpenCode, parseQoder, validateCatalog, parseFx } from "./catalog";

describe("official source collectors", () => {
  test("Claude skips removed commands and keeps aliases", () => {
    const markdown = "## All commands\n| Command | Purpose |\n| `/desktop` | Continue in desktop. Alias: `/app` |\n| `/vim` | Removed in v2.1.92. |\n## Next\n";
    expect(parseClaude(markdown)).toEqual([
      { name: "/desktop", description: "Continue in desktop. Alias: /app", aliases: ["/app"], argsHint: null, category: "Built-in", availability: "unknown" },
    ]);
  });

  test("Claude compacts long subcommand choices within the catalog hint limit", () => {
    const choices = "migrate|upgrade|api-version|managed-agents-onboard|managed-agents-secure|prompt-audit|cost-optimize|build-eval|hillclimb|preserved-thinking-migration";
    const markdown = `## All commands\n| Command | Purpose |\n| \`/claude-api [${choices.replaceAll("|", "\\|")}]\` | Load Claude API reference material. |\n| \`/compact [instructions]\` | Compact context. |\n## Next\n`;
    expect(parseClaude(markdown).map(({ name, argsHint }) => ({ name, argsHint }))).toEqual([
      { name: "/claude-api", argsHint: "[subcommand]" },
      { name: "/compact", argsHint: "[instructions]" },
    ]);
  });

  test("Claude compacts long multi-option hints within the catalog hint limit", () => {
    const hint = "[low\\|medium\\|high\\|xhigh\\|max\\|ultra] [--fix] [--comment] [--include-nits] [--include-pre-existing] [--max-findings n\\|all\\|default] [pr#\\|branch\\|path]";
    const markdown = `## All commands\n| Command | Purpose |\n| \`/code-review ${hint}\` | Review the current diff. |\n## Next\n`;
    const [command] = parseClaude(markdown);
    expect(command!.argsHint).toBe("[low|medium|high|xhigh|max|ultra] [--fix] [--comment] [--include-nits] [--include-pre-existing] …");
    expect(command!.argsHint!.length).toBeLessThanOrEqual(120);
  });

  test("Claude keeps the primary command when a later row describes its subcommands", () => {
    const markdown = "## All commands\n| Command | Purpose |\n| `/design [brief]` | Draft UI mockups. Requires artifacts. |\n| `/design consent`, `/design revoke` | Grant or withdraw access. |\n## Next\n";
    expect(parseClaude(markdown)).toEqual([
      { name: "/design", description: "Draft UI mockups. Requires artifacts.", aliases: [], argsHint: "[brief]", category: "Built-in", availability: "conditional" },
    ]);
  });

  test("Codex honors canonical names, aliases, and debug exclusions", () => {
    const rust = `pub enum SlashCommand {
    #[strum(to_string = "pwd", serialize = "cwd")]
    Pwd,
    #[strum(serialize = "subagents")]
    MultiAgents,
    MemoryDrop,
}
impl SlashCommand {
    pub fn description(self) -> &'static str {
        match self {
            SlashCommand::Pwd => "show working directory",
            SlashCommand::MultiAgents => "switch between agents",
            SlashCommand::MemoryDrop => "DO NOT USE",
        }
    }
}`;
    expect(parseCodex(rust).map(({ name, aliases }) => ({ name, aliases }))).toEqual([
      { name: "/pwd", aliases: ["/cwd"] },
      { name: "/subagents", aliases: [] },
    ]);
  });

  test("OpenCode v2 collects commands from tagged TUI source", () => {
    const source = `{
      title: "Switch session",
      category: "Session",
      slash: { name: "sessions", aliases: ["resume", "continue"] },
      run: () => {},
    }, {
      title: "Unavailable action",
      enabled: false,
      slash: { name: "unshare" },
    }, {
      title: "New session",
      slash: { name: "new" },
    }`;
    expect(parseOpenCode(source).map(({ name, availability, aliases }) => ({ name, availability, aliases }))).toEqual([
      { name: "/new", availability: "default", aliases: [] },
      { name: "/sessions", availability: "default", aliases: ["/continue", "/resume"] },
      { name: "/unshare", availability: "conditional", aliases: [] },
    ]);
  });

  test("Qoder keeps categories and conditional commands", () => {
    const markdown = "## Work Modes\n| Command | Description |\n| `/plan` | Enter Plan mode. |\n| `/tasks` | Open tasks (aliases `/bg`, `/background`). |\n## Conditional Commands\n";
    expect(parseQoder(markdown)).toEqual([
      { name: "/plan", description: "Enter Plan mode.", aliases: [], argsHint: null, category: "Work Modes", availability: "conditional" },
      { name: "/tasks", description: "Open tasks (aliases /bg, /background).", aliases: ["/background", "/bg"], argsHint: null, category: "Work Modes", availability: "unknown" },
    ]);
  });

  test("official command tables keep aliases and stop before unrelated sections", () => {
    const markdown = `### Interactive Slash Commands
#### Session Commands
| Command | Aliases | Description |
| --- | --- | --- |
| \`/sessions\` | \`/resume\`, \`/continue\` | Switch session |
| \`/goal [objective]\` | - | Set a goal when connected to Gateway |
| \`/model\` | - | Switch model |
| \`/new\` | - | Start session |
| \`/help\` | - | Show help |
### Other commands
| Command | Description |
| --- | --- |
| \`/unrelated\` | Not a slash command for this surface |
`;
    const commands = parseCommandTable(markdown, "### Interactive Slash Commands", "### Other commands");
    expect(commands.map((command) => command.name)).toEqual(["/goal", "/help", "/model", "/new", "/sessions"]);
    expect(commands.find((command) => command.name === "/sessions")?.aliases).toEqual(["/continue", "/resume"]);
    expect(commands.find((command) => command.name === "/goal")).toMatchObject({ argsHint: "[objective]", availability: "conditional" });
  });

  test("fx keeps inline and prose aliases, argument hints and section categories", () => {
    const rows = Array.from({ length: 18 }, (_, index) => `| \`/cmd-${index}\` | Example ${index}. |`).join("\n");
    const markdown = `# Slash commands

## Sessions and shell

| Command | Description |
| --- | --- |
| \`/clear\` / \`/new\` | Start a fresh conversation. |
| \`/quit\` | Exit fx. \`/exit\` is an alias. |
| \`/ultrafast [on\\|off\\|status]\` | Toggle it. |

### Saved permission rules

\`\`\`text
/permissions revoke <rule-id>
\`\`\`

## Tools and local data

| Command | Description |
| --- | --- |
| \`/paste\` | Attach a clipboard image when supported. |
${rows}

## Interactive MCP commands

\`\`\`text
/mcp list
\`\`\`
`;
    const commands = parseFx(markdown);
    expect(commands.find((command) => command.name === "/clear")).toMatchObject({ aliases: ["/new"], category: "Sessions and shell" });
    expect(commands.find((command) => command.name === "/quit")?.aliases).toEqual(["/exit"]);
    expect(commands.find((command) => command.name === "/ultrafast")?.argsHint).toBe("[on|off|status]");
    expect(commands.find((command) => command.name === "/paste")).toMatchObject({ category: "Tools and local data", availability: "conditional" });
    expect(commands.map((command) => command.name)).not.toContain("/new");
    expect(commands.map((command) => command.name)).not.toContain("/permissions");
  });

  test("Antigravity CLI parses its official reference table", () => {
    const rows = Array.from({ length: 19 }, (_, index) => `| **\`/example-${index}\`** | Utilities | — | Example ${index}. |`).join("\n");
    const markdown = [
      "## Core slash commands",
      "| Command | Category | Alias | Execution Purpose |",
      rows,
      "| **`/clear`** | Utilities | `/new` | Reset context. |",
      "| **[`/swarm board`](/docs/swarm#live-board)** | Reasoning | — | Show the board. |",
      "| **[`/swarm`](/docs/swarm)** `<task>` | Reasoning | — | Run workers. |",
      "## Default keybindings",
    ].join("\n");
    const commands = parseAntigravity(markdown);
    expect(commands.find((command) => command.name === "/clear")).toMatchObject({ aliases: ["/new"], description: "Reset context." });
    expect(commands.filter((command) => command.name === "/swarm")).toEqual([
      expect.objectContaining({ description: "Run workers.", argsHint: "<task>" }),
    ]);
    expect(commands).toHaveLength(21);
  });

  test("Grok Build tables keep aliases in the command cell and skip subcommand docs", () => {
    const rows = Array.from({ length: 19 }, (_, index) => `| \`/example-${index}\` | Example ${index}. |`).join("\n");
    const markdown = [
      "# Modes and commands",
      "## Core TUI commands",
      "| Command | What it does |",
      rows,
      "| `/quit` (alias `/exit`) | Quit the application |",
      "| `/rename <title>` (alias `/title`) | Rename the current session |",
      "| `/login`, `/logout` | Sign in, or sign out. |",
      "## Shell-provided commands",
      "| `/goal <objective>` | Start a goal. |",
      "## Goals",
      "### Commands",
      "| `/goal <objective>` | Start a goal. |",
      "| `/goal pause` | Pause the goal. |",
    ].join("\n");
    const commands = parseGrok(markdown);
    expect(commands.find((command) => command.name === "/quit")).toMatchObject({ aliases: ["/exit"], argsHint: null, category: "Core TUI commands" });
    expect(commands.find((command) => command.name === "/rename")).toMatchObject({ aliases: ["/title"], argsHint: "<title>" });
    expect(commands.find((command) => command.name === "/logout")).toMatchObject({ description: "Sign in, or sign out." });
    expect(commands.filter((command) => command.name === "/goal")).toEqual([
      expect.objectContaining({ argsHint: "<objective>", category: "Shell-provided commands" }),
    ]);
  });
});

test("catalog validation rejects malformed command data", () => {
  const base = {
    schemaVersion: 1,
    agent: "opencode",
    version: "1.18.32",
    source: { kind: "tagged-source", url: "https://example.com/source", revision: "v1.18.32", sha256: "a".repeat(64) },
    commands: ["/a", "/b", "/c", "/d", "/e"].map((name) => ({ name, description: "Command", aliases: [], argsHint: null, category: "TUI", availability: "default" })),
  };
  expect(() => validateCatalog(base)).not.toThrow();
  expect(() => validateCatalog({ ...base, commands: [...base.commands.slice(0, 4), { ...base.commands[4], name: "/a" }] })).toThrow(/Duplicate command/);
  expect(() => validateCatalog({ ...base, commands: [...base.commands.slice(0, 4), { ...base.commands[4], name: "/bad;rm" }] })).toThrow(/Invalid command/);
  expect(() => validateCatalog({ ...base, commands: [...base.commands.slice(0, 4), { ...base.commands[4], argsHint: "a".repeat(121) }] })).toThrow(/Invalid arguments/);
});
