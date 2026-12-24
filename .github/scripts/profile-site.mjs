import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const rows = () =>
  existsSync(join(out, "stack.jsonl"))
    ? readFileSync(join(out, "stack.jsonl"), "utf8").split("\n").filter(Boolean).map(JSON.parse)
    : [];

while (!rows().some((r) => r.area === "page")) await sleep(20);
const pid = Number(
  execSync("pgrep -f 'node .*output/server/index.mjs' | head -1", { encoding: "utf8" }).trim(),
);
console.log("the Site is", pid);
process.kill(pid, "SIGUSR1");
await sleep(1000);
const [target] = await (await fetch("http://127.0.0.1:9229/json/list")).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener("open", done));
let id = 0;
const waiting = new Map();
socket.addEventListener("message", (m) => {
  const { id: of, result } = JSON.parse(m.data);
  waiting.get(of)?.(result);
});
const send = (method, params = {}) =>
  new Promise((done) => {
    waiting.set(++id, done);
    socket.send(JSON.stringify({ id, method, params }));
  });
await send("Profiler.enable");
await send("Profiler.setSamplingInterval", { interval: 500 });
await send("Profiler.start");
console.log("profiling after", rows().length, "rows");
while (!existsSync(join(out, "done"))) await sleep(200);
const { profile } = await send("Profiler.stop");
writeFileSync(join(out, "site.cpuprofile"), JSON.stringify(profile));
console.log("written", profile.samples.length, "samples");
socket.close();
