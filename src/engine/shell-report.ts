/** Fixed recognizers for direct, finite compiler/test invocations. No shell evaluation. */
export type ReportCommand = "node --test --test-reporter=tap" | "tsc --pretty false" | "tsc --pretty false --listFiles";
export interface ShellReport {
  readonly kind: "node-tests" | "typescript";
  readonly text: string;
}

export function reportCommand(command: unknown): ReportCommand | undefined {
  if (typeof command !== "string" || !/^[\w./:=*? @\\-]+$/.test(command)) return;
  const args = command.trim().split(/ +/);
  if (args[0] === "node" && args[1] === "--test" && args[2] === "--test-reporter=tap" &&
      args.slice(3).every(path => path.length > 0 && !path.startsWith("-"))) return "node --test --test-reporter=tap";
  if (args[0] !== "tsc" || !args.includes("--pretty") || args[args.indexOf("--pretty") + 1] !== "false") return;
  let files = false;
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--pretty" && args[++i] === "false") continue;
    if (arg === "-p" || arg === "--project") {
      if (!args[++i] || args[i]!.startsWith("-")) return;
    } else if (arg === "--listFiles") files = true;
    else if (arg !== "--noEmit" && arg.startsWith("-")) return;
  }
  return files ? "tsc --pretty false --listFiles" : "tsc --pretty false";
}

const footerFields = ["tests", "suites", "pass", "fail", "cancelled", "skipped", "todo"] as const;
type Outcome = "pass" | "fail" | "cancelled" | "skipped" | "todo";

// Limit the first version to flat Node TAP subtests. Nested plans, bailouts,
// unknown console diagnostics and inconsistent footers keep the full report.
function nodeTests(lines: string[], exit: number): ShellReport | undefined {
  const line = (i: number) => lines[i]?.replace(/\r$/, "") ?? "";
  if (line(0) !== "TAP version 13") return;
  const counts: Record<Outcome, number> = { pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  const failures: string[] = [];
  let i = 1, tests = 0;
  while (line(i).startsWith("# Subtest: ")) {
    const start = i;
    const name = line(i++).slice("# Subtest: ".length);
    const verdict = /^(ok|not ok) ([1-9]\d*) - (.+?)(?: # (SKIP|TODO)(?: .*)?)?$/.exec(line(i++));
    if (!verdict || Number(verdict[2]) !== ++tests || verdict[3] !== name) return;
    if (line(i++) !== "  ---") return;
    let cancelled = false, timingSeen = false, failureTypeSeen = false;
    while (i < lines.length && line(i) !== "  ...") {
      const detail = line(i++);
      if (!detail.startsWith("  ") && detail !== "") return;
      if (/^  duration_ms: \d+(?:\.\d+)?$/.test(detail)) {
        if (timingSeen) return;
        timingSeen = true;
      }
      if (/^  failureType: ['"][a-zA-Z]+['"]$/.test(detail)) failureTypeSeen = true;
      if (/^  failureType: ['"]cancelledByParent['"]$/.test(detail)) cancelled = true;
      // Successful records must only contain known timing/type fields.
      if (verdict[1] === "ok" && !/^  (?:duration_ms: \d+(?:\.\d+)?|type: 'test')$/.test(detail)) return;
    }
    if (line(i++) !== "  ..." || !timingSeen || (verdict[1] === "not ok" && !failureTypeSeen)) return;
    const outcome: Outcome = verdict[4] === "TODO" ? "todo" : verdict[4] === "SKIP" ? "skipped" :
      cancelled ? "cancelled" : verdict[1] === "not ok" ? "fail" : "pass";
    counts[outcome]++;
    if (verdict[1] === "not ok") failures.push(lines.slice(start, i).join("\n"));
  }
  if (tests === 0 || line(i++) !== `1..${tests}`) return;
  for (const key of footerFields) {
    const expected = key === "tests" ? tests : key === "suites" ? 0 : counts[key];
    if (line(i++) !== `# ${key} ${expected}`) return;
  }
  if (!/^# duration_ms \d+(?:\.\d+)?$/.test(line(i++)) || i !== lines.length) return;
  if (exit !== (counts.fail + counts.cancelled > 0 ? 1 : 0)) return;
  const summary = `Node TAP reported ${tests} tests, ${counts.pass} passed, ${counts.fail} failed, ${counts.skipped} skipped, ${counts.cancelled} cancelled, ${counts.todo} TODO. Host exit ${exit}.`;
  return { kind: "node-tests", text: [summary, ...failures].join("\n") };
}

function typeScript(lines: string[], exit: number, listFiles: boolean): ShellReport | undefined {
  let diagnostics = 0, files = 0;
  const preserved: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    if (/^(?:.+\([1-9]\d*,[1-9]\d*\): )?error TS[1-9]\d*: \S/.test(line)) {
      if (files) return;
      diagnostics++;
      preserved.push(raw);
    } else if (diagnostics && !files && /^(?:[ \t]+\S|$)/.test(line)) {
      preserved.push(raw);
    } else if (listFiles && /^(?:[A-Za-z]:[\\/]|\/)[^\r\n]+\.(?:[cm]?[jt]sx?|json)$/i.test(line)) {
      files++;
    } else return;
  }
  if ((!diagnostics && !files) || (diagnostics ? exit !== 1 && exit !== 2 : exit !== 0)) return;
  const summary = `TypeScript reported ${diagnostics} diagnostic${diagnostics === 1 ? "" : "s"}. Host exit ${exit}.${files ? ` File listing: ${files} paths.` : ""}`;
  return { kind: "typescript", text: [summary, ...preserved].join("\n") };
}

export function parseShellReport(command: ReportCommand, text: string, exit: number): ShellReport | undefined {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) || /\r(?!\n)/.test(text)) return;
  const lines = text.split("\n");
  if (!lines.at(-1)) lines.pop();
  return command === "node --test --test-reporter=tap" ? nodeTests(lines, exit)
    : typeScript(lines, exit, command === "tsc --pretty false --listFiles");
}
