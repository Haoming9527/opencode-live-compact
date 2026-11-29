import { test } from "node:test"
import assert from "node:assert/strict"
import type { ModelRef, SessionMessageInfo } from "@opencode/client"
import { displayLines, sessionDisplay } from "../src/tui/display.ts"

const model: ModelRef = {providerID: "fixture", id: "model"}
const msg = (type: string, id: string, data: object = {}) => ({
  type, id, time: { created: 1 }, ...data
}) as SessionMessageInfo
const receipt = {version: 1, beforeTokens: 9000, afterTokens: 6000, items: {"node-tests": 1, typescript: 2}}
const cut = msg("compaction","cut", {status:"completed", model, metadata:{liveCompact:"replacement-v1", liveCompactReceipt:receipt}})
const measured = msg("assistant","use",{model,content:[], tokens:{input:10, output:40,reasoning:65,cache:{read:200,write:90}}})

test("usage switches from measured input including cache to a committed estimate and back after the next request", () => {
  const canonical = {...model,variant:"default"}
  assert.deepEqual(sessionDisplay([measured],canonical).usage,{tokens:300,estimated:false})
  assert.deepEqual(sessionDisplay([measured,cut,cut],canonical),{usage:{tokens:6000,estimated:true},lastCut:receipt})
  const view=sessionDisplay([cut,measured],model)
  assert.deepEqual(view.usage,{tokens:300,estimated:false})
  const wide = displayLines(view,10_000,90)
  assert.match(wide,/300 \/ 10K \(3%\)/)
  assert.match(wide,/~9K → ~6K · ~3K removed \(33%\) · 1 node-tests, 2 typescript/)
  assert.doesNotMatch(displayLines(view,undefined,32),/\n|%/)
})

test("native windows, provider/model switches, unknown receipts and no-ops do not show stale estimates", () => {
  const noop=msg("compaction","noop",{status:"completed",model,metadata:{liveCompact:"replacement-noop"}})
  assert.equal(sessionDisplay([measured,noop],model).usage?.tokens,300)
  const switched=msg("model-switched","switch",{model})
  assert.deepEqual(sessionDisplay([cut,switched],model),{})
  assert.deepEqual(sessionDisplay([cut],{...model,id:"other"}),{})
  for(const metadata of [{}, {liveCompact:"replacement-v1"}, {liveCompact:"replacement-v1",liveCompactReceipt:{...receipt,afterTokens:9001}}]) {
    const native=msg("compaction","boundary",{status:"completed",model,metadata})
    assert.deepEqual(sessionDisplay([measured,cut,native],model),{})
  }
})
const recall=(state:object)=>msg("assistant","ask",{model,content:[{type:"tool",id:"call",name:"live_compact_recall",state}]})
const completed=(payload:unknown)=>recall({status:"completed",content:[{type:"text",text:JSON.stringify(payload)}]})
test("recall status exposes only actual bounded page counts and known errors, never input or returned text", () => {
  const read=recall({status:"running",input:{reference:"private"}})
  assert.equal(sessionDisplay([read],model).recall,"Retrieving…")
  assert.equal(sessionDisplay([read,msg("idle","end",{outcome:"interrupted"})],model).recall,"Recall interrupted")
  const page=completed({status:"ok",text:"🔎é",nextOffset:2})
  assert.equal(sessionDisplay([page],model).recall,"Retrieved 2 characters · more available")
  assert.equal(sessionDisplay([completed({status:"invalid_range"})],model).recall,"Recall · invalid range")
  for(const reason of ["expired","missing","unreadable","storage-unavailable"]) {
    assert.equal(sessionDisplay([completed({status:"unavailable",reason})],model).recall,"Recall · "+reason)
  }
  assert.equal(sessionDisplay([completed({status:"unavailable",reason:"secret log text"})],model).recall,"Recall result unavailable")
  assert.deepEqual(sessionDisplay([],model),{})
})
