// Captures the phone screens out of the family-app prototypes into raw/.
// Run: node brand/play/phones.cjs [list]     (needs Microsoft Edge and Node 22+)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { pathToFileURL } = require("url");
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const protos = path.resolve(__dirname, "../../docs/design/mobile/prototype");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "phones-"));
  const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
    "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    target = await fetch("http://127.0.0.1:9333/json").then((r) => r.json())
      .then((l) => l.find((t) => t.type === "page")).catch(() => null);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    waiting.get(m.id)?.(m);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;

  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 3, mobile: false });
  const wanted = process.argv[2] === "list" ? null : JSON.parse(fs.readFileSync(path.join(__dirname, "phones.json"), "utf8"));

  for (const file of ["student-attendance-results-v2.html", "student-home-v3.html"]) {
    await send("Page.navigate", { url: pathToFileURL(path.join(protos, file)).href });
    await sleep(2500);
    const phones = await run(`[...document.querySelectorAll(".phone")].map((p, i) => {
      const r = p.getBoundingClientRect();
      return { i, x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height, text: p.innerText.replace(/\\s+/g, " ").slice(0, 110) };
    })`);
    if (!wanted) {
      console.log(file);
      for (const p of phones) console.log(" ", p.i, Math.round(p.w), "x", Math.round(p.h), p.text);
    }
    for (const p of phones) {
      const name = wanted ? wanted[`${file}#${p.i}`] : `${file.replace(".html", "")}-${p.i}`;
      if (!name) continue;
      const shot = await send("Page.captureScreenshot", {
        format: "png", captureBeyondViewport: true,
        clip: { x: p.x, y: p.y, width: p.w, height: p.h, scale: 1 },
      });
      fs.writeFileSync(path.join(__dirname, "raw", `${name}.png`), Buffer.from(shot.data, "base64"));
    }

    // the Homework screen is drawn on top of the Home design
    if (wanted && file === "student-home-v3.html") {
      console.log("tab swapped:", await run(fs.readFileSync(path.join(__dirname, "homework-screen.js"), "utf8")));
      await sleep(800);
      const p = phones[0];
      const shot = await send("Page.captureScreenshot", {
        format: "png", captureBeyondViewport: true, clip: { x: p.x, y: p.y, width: p.w, height: p.h, scale: 1 },
      });
      fs.writeFileSync(path.join(__dirname, "raw", "parent-homework.png"), Buffer.from(shot.data, "base64"));
    }
  }
  await send("Browser.close").catch(() => {});
  edge.kill();
  process.exit(0);
})();
