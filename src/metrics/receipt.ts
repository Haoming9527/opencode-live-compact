import type { SessionContext } from "@opencode/plugin/promise/session"
import { reportCommand } from "../engine/shell-report.ts"
import { tokensAfterPart } from "../hooks/context.ts"

type Message = SessionContext["messages"][number]

/** Measure the accepted window with the same local estimator on both sides. */
export function cutReceipt(original: readonly Message[], replacement: readonly Message[], primaryOverheadTokens?: number) {
  // Older queued plans and legacy single-card replacements have no comparable receipt.
  if (primaryOverheadTokens === undefined || !Number.isSafeInteger(primaryOverheadTokens) ||
      primaryOverheadTokens < 0 || original.length !== replacement.length) return
  const items: Record<string, number> = {}
  const shellKinds = new Map<string, string>()
  let beforeTokens = primaryOverheadTokens
  let delta = 0
  for (const [index, before] of original.entries()) {
    const after = replacement[index]!
    if (before.role === "assistant") {
      for (const part of before.content) {
        if (part.type !== "tool-call" || part.name !== "shell") continue
        const input = part.input
        const command = input && typeof input === "object" && "command" in input ? reportCommand(input.command) : undefined
        if (command) shellKinds.set(part.id, command.startsWith("node ") ? "node-tests" : "typescript")
      }
    }
    const beforeContent = tokensAfterPart(before, -1)
    beforeTokens += 4 + beforeContent
    if (before === after) continue
    if (before.role !== after.role || before.content.length !== after.content.length) return
    delta += beforeContent - tokensAfterPart(after, -1)
    for (const [partIndex, part] of before.content.entries()) {
      if (part === after.content[partIndex]) continue
      let kind = "assistant_text"
      if (part.type === "tool-result") kind = part.name === "shell" ? shellKinds.get(part.id) ?? "shell" : part.name
      items[kind] = (items[kind] ?? 0) + 1
    }
  }
  if (delta <= 0) return
  return { version: 1, beforeTokens, afterTokens: beforeTokens - delta, items }
}
