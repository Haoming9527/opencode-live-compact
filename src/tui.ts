import { Plugin } from "@opencode/plugin/tui"
import { jsx } from "@opentui/solid/jsx-runtime"
import { useTerminalDimensions } from "@opentui/solid"
import { createMemo } from "solid-js"
import { displayLines, sessionDisplay } from "./tui/display.ts"

export default Plugin.define({
  id: "opencode-live-compact",
  setup(ctx) {
    return ctx.ui.slot({
      append: "session.composer.top",
      render(input) {
        const dimensions = useTerminalDimensions()
        const selected = () => ctx.data.session.get(input.sessionID)?.model
        const snapshot = createMemo(() => sessionDisplay(ctx.data.session.message.list(input.sessionID), selected()))
        const text = createMemo(() => {
          const model = selected()
          const info = model && ctx.data.location.model.list(ctx.location)?.find(item =>
            item.id === model.id && item.providerID === model.providerID)
          return displayLines(snapshot(), info?.limit.context, dimensions().width)
        })
        return jsx("text", {
          get content() { return text() },
          get visible() { return text().length > 0 },
        })
      },
    })
  },
})
