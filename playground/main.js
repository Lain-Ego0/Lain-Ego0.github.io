import { load } from "./loader.js";
import { simulation, stations, demoCommand } from "./engine.js";

import { viewer } from "./view.js";

const $ = (id) => document.getElementById(id);
const tracks = {
  map: "Parkour16 全障碍地图",
  wall: "45 cm 高台",
  stairs: "四级台阶",
  step: "20 cm 矮台",
  blocks: "连续障碍",
  flat: "平地",
};
const slopes = {
  hard: "重载上坡",
  mid: "缓坡推箱",
  light: "平地推箱",
  custom: "自定义",
};
const scenes = {
  mixed: slopes,
  vision: tracks,
  php: { stairs: tracks.stairs, blocks: tracks.blocks, flat: tracks.flat },
};
const params = { hard: [15, 15], mid: [10, 7], light: [5, 0] };
let view,
  sim,
  busy = false,
  running = false,
  auto = true,
  fast = false,
  station = 0,
  visionTrack = "map",
  pushTrack = "hard";
let tickTime = 0,
  acc = 0,
  activeStep,
  cycle = 1,
  lastUI = 0;
const keys = new Set();
let joy = [0, 0];
const isVision = () => $("policy").value !== "mixed";
function state(run) {
  running = run;
  document.body.classList.toggle("paused", !run);
  $("pause").textContent = run ? "暂停" : "继续";
  $("state").textContent = run ? "运行中" : "已暂停";
  tickTime = performance.now();
  acc = 0;
}
function menu() {
  const v = isVision();
  $("course").replaceChildren(
    ...Object.entries(scenes[$("policy").value]).map(
      ([k, label]) => new Option(label, k),
    ),
  );
  $("course").value = v ? visionTrack : pushTrack;
}
function progress(n, total) {
  $("stage").textContent = total ? "下载仿真资源" : "使用已加载的资源";
  $("loadbar").hidden = !total;
  $("loadbar").max = total || 1;
  $("loadbar").value = n;
  $("percent").textContent = total ? Math.floor((n * 100) / total) + "%" : "";
  $("amount").textContent = total
    ? [n, total].map((v) => (v / 1048576).toFixed(2)).join(" / ") + " MiB"
    : "";
}
function fail(e) {
  console.error(e);
  running = false;
  $("boot").hidden = false;
  $("retry").hidden = false;
  $("stage").textContent = "加载或运行失败：" + e.message;
}
function selectMode(enabled) {
  auto = enabled;
  $("auto").setAttribute("aria-pressed", String(auto));
  $("manual").setAttribute("aria-pressed", String(!auto));
  if (auto) fast = command() === 6;
  $("route").textContent = auto ? "自动巡回 / 点击跳转" : "手动探索 / 点击跳转";
  $("speed").textContent = fast ? "跑步" : "步行";
  $("speed").setAttribute("aria-pressed", String(fast));
}
function clearInput() {
  keys.clear();
  joy = [0, 0];
  $("stick").firstElementChild.style.transform = "";
  view?.release();
}
function command() {
  if (auto && sim.map) return stations[station].command(sim.k);
  if (auto && sim.vision) return demoCommand(sim.key, sim.course, sim.k);
  const forward = Number(keys.has("w")) - Number(keys.has("s")) + joy[1];
  const side =
    Number(keys.has("a") || keys.has("q")) -
    Number(keys.has("d") || keys.has("e")) +
    joy[0];
  if (forward < -0.25) return 11;
  if (Math.max(forward, Math.abs(side)) < 0.25) return 0;
  return (
    (fast ? 6 : 1) +
    (Math.abs(side) < 0.25 ? 0 : (side > 0 ? 1 : 3) + (forward > 0.25 ? 0 : 1))
  );
}
function labels() {
  const v = sim.vision;
  $("map").hidden = !sim.map;
  if (sim.map)
    document
      .querySelectorAll("#zones button")
      .forEach((b, i) => b.setAttribute("aria-pressed", String(i === station)));
  $("pushInfo").hidden = v;
  $("visionInfo").hidden = !v;
  $("depthPanel").hidden = !v || !$("telemetry").hidden;
  $("title").textContent = v
    ? sim.map
      ? `${station + 1} / ${stations.length}　${stations[station].title}`
      : scenes[sim.key][visionTrack]
    : +$("slope").value
      ? "坡面推箱"
      : "平地推箱";
  $("summary").textContent = v
    ? sim.key === "php"
      ? "深度编码器 / 29 关节"
      : "Parkour16 · 170000 步 / 29 关节"
    : "参考轨迹跟踪 / 23 关节";
  $("help").textContent = matchMedia("(pointer:coarse)").matches
    ? v
      ? "摇杆控制方向，开启施力后拖动场景"
      : "双指缩放，开启施力后拖动场景"
    : v
      ? "WASD 接管方向　Shift 拖动施力　滚轮缩放"
      : "拖动旋转　滚轮缩放　Shift 拖动施力　每格 0.5 m";
}
async function start() {
  if (busy) return;
  busy = true;
  running = false;
  clearInput();
  $("boot").hidden = false;
  $("retry").hidden = true;
  $("stage").textContent = "读取资源清单";
  $("loadbar").hidden = true;
  $("percent").textContent = "";
  $("amount").textContent = "";
  document
    .querySelectorAll("header select,header button,footer input")
    .forEach((el) => (el.disabled = true));
  try {
    await activeStep;
    const assets = await load($("policy").value, progress, (t) => {
      $("stage").textContent = t;
      if (!$("loadbar").hidden) $("percent").textContent = "下载完成";
    });
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    view ??= viewer(assets.T, $("scene"));
    sim?.dispose();
    sim = null;
    const mass = +$("mass").value,
      slope = +$("slope").value;
    sim = simulation({ ...assets, course: visionTrack, mass, slope });
    cycle = 1;
    station = 0;
    selectMode(true);
    view.setup(sim, assets.mesh, mass);

    labels();
    $("stage").textContent = "执行首帧推理";
    await new Promise((r) => requestAnimationFrame(r));
    await sim.step(command());
    view.draw();
    telemetry();
    await new Promise((r) => requestAnimationFrame(r));
    $("boot").hidden = true;
    state(true);
  } catch (err) {
    fail(err);
  } finally {
    busy = false;
    document
      .querySelectorAll("header select,header button,footer input")
      .forEach((el) => (el.disabled = false));
  }
}
const directions = [
  "站立",
  "前进",
  "左前",
  "左转",
  "右前",
  "右转",
  "跑步",
  "左前跑",
  "左转跑",
  "右前跑",
  "右转跑",
  "后退",
];
function telemetry() {
  const { d, vision, depth, action } = sim,
    q = d.qpos;
  if (sim.map) {
    $("marker").style.left = 50 + (50 * q[0]) / sim.area.x + "%";
    $("marker").style.top = 50 - (50 * q[1]) / sim.area.y + "%";
  }
  if (vision && auto && fast !== (command() === 6)) selectMode(true);
  $("clock").textContent = d.time.toFixed(2) + " s";
  if (vision && depth) {
    $("cmd").textContent = directions[command()];
    const ctx = $("depth").getContext("2d"),
      pixels = ctx.createImageData(ctx.canvas.width, ctx.canvas.height);
    for (let i = 0; i < pixels.data.length / 4; i++) {
      const c = 0.5 - depth[i];
      pixels.data.set([15 + 205 * c, 43 + 195 * c, 66 + 172 * c, 255], 4 * i);
    }
    ctx.putImageData(pixels, 0, 0);
  } else if (!vision) {
    const distance = q[32] - sim.startX;
    $("distance").textContent = distance.toFixed(2) + " m";
    $("travel").value = distance;
  }
  if (!$("telemetry").hidden) {
    $("coords").textContent =
      "机身坐标 (m)　" +
      [...q.slice(0, 3)].map((n) => n.toFixed(2)).join(" / ");
    $("contacts").textContent =
      "接触点 " +
      d.ncon +
      "　网格 0.5 m　场地 " +
      2 * sim.area.x +
      " × " +
      2 * sim.area.y +
      " m";
    $("rate").textContent =
      "第 " + cycle + " 轮　策略步 " + sim.k + "　物理步长 5 ms";

    const ctx = $("actions").getContext("2d");
    ctx.clearRect(0, 0, 460, 140);
    const w = 460 / action.length;
    action.forEach((a, i) => {
      ctx.fillStyle =
        a > 0
          ? getComputedStyle(document.documentElement).getPropertyValue(
              "--primary",
            )
          : "#d27c32";
      ctx.fillRect(i * w, 50, w - 3, -Math.min(48, Math.max(-48, a * 18)));
    });
  }
}
async function animate(time) {
  try {
    if (sim && !busy && $("boot").hidden) {
      if (running && !document.hidden) {
        acc += Math.max(0, Math.min(0.08, (time - tickTime) / 1000));
        for (let n = 0; n < 4 && acc >= 0.02 && running && !busy; n++) {
          const q = sim.d.qpos;
          const { area, map } = sim;
          const outside = Math.abs(q[0]) > area.x || Math.abs(q[1]) > area.y;
          const t = stations[station];
          const end = auto && q[0] > (map ? t.x + t.finish : 8.25);
          const failed =
            outside || q[2] < 0.24 || (map && auto && (sim.k >= 600 || Math.abs(q[1] - t.y) > 4));
          if (sim.vision ? failed || end : sim.k === 450) {
            if (map && auto) {
              station = (station + 1) % stations.length;
              labels();
              if (failed) $("summary").textContent = "上一区未完成，继续巡回";
            }
            view.release();
            sim.reset(station);
            if (auto) selectMode(true);
            cycle++;
          }
          acc -= 0.02;
          activeStep = sim.step(command());
          await activeStep;
        }
      }
      if (!busy) {
        view.draw();
        if (time - lastUI > 70) {
          telemetry();
          lastUI = time;
        }
      }
    }
  } catch (e) {
    fail(e);
  }
  tickTime = time;
  requestAnimationFrame(animate);
}
$("policy").onchange = () => {
  if (isVision()) visionTrack = Object.keys(scenes[$("policy").value])[0];
  menu();
  start();
};
$("course").onchange = () => {
  if (isVision()) visionTrack = $("course").value;
  else {
    pushTrack = $("course").value;
    if (params[pushTrack])
      [$("mass").value, $("slope").value] = params[pushTrack];
    readParams();
  }
  start();
};
function readParams() {
  $("kg").value = $("mass").value + " kg";
  $("deg").value = $("slope").value + "°";
}
for (const id of ["mass", "slope"]) {
  $(id).oninput = readParams;
  $(id).onchange = () => {
    pushTrack = $("course").value = "custom";
    readParams();
    start();
  };
}
$("pause").onclick = () => state(!running);
$("reset").onclick = async () => {
  await activeStep;
  if (!busy && sim) {
    clearInput();
    sim.reset(station);
    labels();
    if (auto) selectMode(true);
    view.home();
    cycle = 1;
    telemetry();
    state(true);
  }
};
$("retry").onclick = () => location.reload();
$("home").onclick = () => view.home();
$("monitor").onclick = () => {
  $("telemetry").hidden = !$("telemetry").hidden;
  $("monitor").setAttribute("aria-expanded", String(!$("telemetry").hidden));
  labels();
  telemetry();
};
$("close").onclick = () => $("monitor").click();
stations.forEach((t, i) => {
  const b = document.createElement("button");
  b.textContent = t.title.replace("慢速攀爬 ", "慢攀 ").replace("快速攀爬 ", "快攀 ").replace(" cm", "");
  const tile = document.createElement("canvas");
  tile.width = 240;
  tile.height = 160;
  const ctx = tile.getContext("2d");
  ctx.scale(20, -20);
  ctx.translate(2, -4);
  ctx.fillRect(-t.approach, -1.3, 0.12, 2.6);
  for (const o of t.boxes) {
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(o.yaw || 0);
    ctx.fillRect(-o.w / 2, -o.d / 2, o.w, o.d);
    ctx.restore();
  }
  b.append(tile);
  b.dataset.num = i + 1;
  b.title = `${i + 1} · ${t.title} · ${t.source.split("__")[0]}`;
  b.setAttribute("aria-label", b.title);
  b.onclick = () => {
    if (!busy && sim.map) {
      station = i;
      $("reset").click();
    }
  };
  $("zones").append(b);
});
$("manual").onclick = () => {
  clearInput();
  selectMode(false);
};
$("auto").onclick = () => {
  selectMode(true);
  $("reset").click();
};
function theme(value) {
  document.documentElement.dataset.theme = value;
  if (sim && !busy) view.recolor();
}
$("theme").onclick = () => {
  const value =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  theme(value);
  localStorage.setItem("theme", value);
};
window.addEventListener("storage", (e) => {
  if (e.key === "theme") theme(e.newValue || "light");
});
$("speed").onclick = () => {
  fast = !fast;
  selectMode(false);
};
window.addEventListener("keydown", (e) => {
  if (
    busy ||
    !sim ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.matches("input") ||
    (e.target.matches("select") && e.key === " ")
  )
    return;
  const key = e.key.toLowerCase();
  if (key === " " && !e.target.matches("button")) {
    e.preventDefault();
    if (!e.repeat) $("pause").click();
  }
  if (key === "r" && !e.repeat) $("reset").click();
  if (sim.vision && ["w", "s", "a", "d", "q", "e"].includes(key)) {
    e.preventDefault();
    keys.add(key);
    selectMode(false);
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener("blur", clearInput);
const stick = $("stick");
function move(e) {
  const rect = stick.getBoundingClientRect(),
    x = rect.left + rect.width / 2 - e.clientX,
    y = rect.top + rect.height / 2 - e.clientY;
  const s = Math.max(rect.width * 0.3, Math.hypot(x, y));
  joy = [x / s, y / s];
  stick.firstElementChild.style.transform =
    "translate(" + -joy[0] * 22 + "px," + -joy[1] * 22 + "px)";
}
stick.onpointerdown = (e) => {
  stick.setPointerCapture(e.pointerId);
  selectMode(false);
  move(e);
};
stick.onpointermove = (e) => {
  if (stick.hasPointerCapture(e.pointerId)) move(e);
};
stick.onlostpointercapture = clearInput;
document.addEventListener("visibilitychange", () => {
  clearInput();
  tickTime = performance.now();
  acc = 0;
});
$("forceMode").onclick = () => {
  const b = $("forceMode");
  b.setAttribute(
    "aria-pressed",
    String(b.getAttribute("aria-pressed") !== "true"),
  );
  view.release();
};
const requested = new URLSearchParams(location.search).get("policy");
if (Object.hasOwn(scenes, requested)) $("policy").value = requested;
$("policy").onchange();
requestAnimationFrame(animate);
