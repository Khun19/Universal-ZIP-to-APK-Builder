import { runSandboxCommand } from "../../sandbox-adapter.ts";
import { createUntrustedBuildEnvironment } from "../../build-environment.ts";
import type { ProjectAnalysis } from "@workspace/shared";
export interface BuildRequest { workspace: string; analysis: ProjectAnalysis; onLog: (line: string) => void; timeoutMs?: number; }
export function commandFor(analysis: ProjectAnalysis): { command: string; args: string[] } {
  if (analysis.framework === "Native Android") return { command: "./gradlew", args: ["assembleDebug", "--no-daemon", "--stacktrace"] };
  if (analysis.framework === "Capacitor") return { command: "sh", args: ["-lc", "npx cap sync android && cd android && ./gradlew assembleDebug --no-daemon --stacktrace"] };
  return { command: "sh", args: ["-lc", "npm install --ignore-scripts && npm run build && npx cap add android && npx cap sync android && cd android && ./gradlew assembleDebug --no-daemon --stacktrace"] };
}
export async function runBuild(request: BuildRequest): Promise<string> {
  const { command, args } = commandFor(request.analysis);
  const timeoutMs = request.timeoutMs ?? 900000;
  const environment = createUntrustedBuildEnvironment(process.env, request.workspace, {
    CI: "1", npm_config_fund: "false", npm_config_audit: "false",
  });
  const result = await runSandboxCommand({
    schemaVersion: 1, command, args,
    cwd: request.workspace, workspaceRoot: request.workspace,
    env: Object.fromEntries(Object.entries(environment).filter((entry) => typeof entry[1] === "string")) as Record<string, string>,
    timeoutMs, maxOutputBytes: 8 * 1024 * 1024,
    resourceProfile: "build", networkPolicy: "dependency-proxy",
  });
  if (result.stdout) request.onLog(result.stdout);
  if (result.stderr) request.onLog(result.stderr);
  return request.workspace;
}