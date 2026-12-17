import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { promises as fs } from "node:fs";
import path from "node:path";

const MAX_BYTES = 256 * 1024;

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: `Error: ${message}` }],
    details: {},
  };
}

export default function (pi: ExtensionAPI) {
  const roots = (process.env.RESENSA_SKILL_ROOTS ?? "")
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => path.resolve(p));

  const insideRoots = async (file: string): Promise<boolean> => {
    const realFile = await fs.realpath(file).catch(() => null);
    if (!realFile) return false;
    for (const root of roots) {
      const realRoot = await fs.realpath(root).catch(() => null);
      if (!realRoot) continue;
      if (realFile === realRoot) return false;
      if (realFile.startsWith(realRoot + path.sep)) return true;
    }
    return false;
  };

  pi.registerTool({
    name: "skill_read",
    label: "Read skill file",
    description:
      "Read a file inside an enabled Resensa skill directory (SKILL.md, references, scripts). Use the skill path advertised in the system prompt. Read-only, restricted to enabled skills.",
    parameters: Type.Object({
      path: Type.String({
        description: "Path to a file inside an enabled skill directory (absolute, or relative to a skill directory)",
      }),
    }),
    async execute(_toolCallId, params) {
      const raw = String((params as { path?: string }).path ?? "").trim();
      if (!raw) return errorResult("path is required");
      if (raw.includes("\0")) return errorResult("invalid path");

      const candidates: string[] = [];
      if (path.isAbsolute(raw)) {
        candidates.push(path.resolve(raw));
      } else {
        for (const root of roots) candidates.push(path.resolve(root, raw));
      }
      for (let candidate of candidates) {
        if (!(await insideRoots(candidate))) continue;
        let stat = await fs.stat(candidate).catch(() => null);
        if (stat && stat.isDirectory()) {
          candidate = path.join(candidate, "SKILL.md");
          if (!(await insideRoots(candidate))) continue;
          stat = await fs.stat(candidate).catch(() => null);
        }
        if (!stat || !stat.isFile()) continue;
        if (stat.size > MAX_BYTES) return errorResult("file is too large (max 256 KB)");
        const text = await fs.readFile(candidate, "utf8");
        return { content: [{ type: "text" as const, text }], details: {} };
      }
      return errorResult("file not found in enabled skill directories");
    },
  });
}
