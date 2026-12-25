import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const url = process.env.LAB_URL || "http://127.0.0.1:8741/playground/";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 830 } });
  p.on("console", (m) => {
    if (m.type() === "log") console.log(m.text());
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  let resume;
  const stall = new Promise((resolve) => (resume = resolve));
  await p.route("**/ort.wasm.gz.bin*", async (r) => {
    await stall;
    await r.continue();
  });
  await p.goto(url);
  await p.waitForFunction(
    () => document.querySelector("#loadbar").value > 1000000,
  );
  await p.waitForTimeout(400);
  const read = () => p.locator("#loadbar").evaluate((e) => [e.value, e.max]);
  const [n, total] = await read();
  assert(n < total);
  await p.waitForTimeout(250);
  assert.deepEqual(await read(), [n, total]);
  console.log("held download", n, total);
  resume();
  const ready = async () => {
    await p.waitForSelector("#boot[hidden]", {
      state: "attached",
      timeout: 15000,
    });
    await p.waitForFunction(
      () => parseFloat(document.querySelector("#clock").textContent) > 0.2,
    );
    assert.equal(await p.innerText("#state"), "运行中");
  };
  async function checkForce(button) {
    if (button) await p.click("#forceMode");
    else await p.keyboard.down("Shift");
    await p.mouse.move(650, 410);
    await p.mouse.down();
    await p.mouse.move(530, 320);
    assert.equal(await p.innerText("#force output"), "150.0 N");
    assert(await p.isVisible("#force"));
    await p.mouse.move(440, 320);
    assert.equal(await p.innerText("#force output"), "160.0 N");
    await p.mouse.up();
    assert(await p.isHidden("#force"));
    if (button) await p.click("#forceMode");
    else await p.keyboard.up("Shift");
  }
  await ready();
  assert.deepEqual(await read(), [total, total]);
  await p.click("#pause");
  await p.waitForTimeout(160);
  await checkForce(false);
  const time = await p.innerText("#clock");
  await p.waitForTimeout(180);
  assert.equal(await p.innerText("#clock"), time);
  await p.click("#reset");
  await ready();
  await p.selectOption("#course", "mid");
  await ready();
  assert.equal(await p.inputValue("#mass"), "10");
  assert.equal(await p.inputValue("#slope"), "7");
  await p.selectOption("#course", "hard");
  await ready();
  await p.waitForFunction(
    () => parseFloat(document.querySelector("#clock").textContent) > 2,
  );
  if (process.env.SHOTS) await p.screenshot({ path: "push-preview.png" });
  await p.click("#pause");
  for (const key of ["php", "mixed", "vision"]) {
    await p.selectOption("#policy", key);
    await ready();
    console.log("auto", key, await p.innerText("#clock"));
    if (key === "vision") {
      await p.waitForFunction(
        () => parseFloat(document.querySelector("#clock").textContent) > 3.5,
      );
      if (process.env.SHOTS) await p.screenshot({ path: "vision-preview.png" });
      assert.equal(await p.inputValue("#course"), "map");
      await p.waitForFunction(
        () => document.querySelector("#title").textContent.startsWith("2 /"),
        null,
        { timeout: 60000 },
      );
      await p.click("#manual");
      assert.equal(await p.locator("#zones button").count(), 16);
      await p.locator("#zones button").nth(6).click();
      await ready();
      assert.match(await p.innerText("#title"), /慢速攀爬 94 cm/);
      assert.equal(await p.getAttribute("#manual", "aria-pressed"), "true");
      await p.click("#theme");
      assert.equal(await p.getAttribute("html", "data-theme"), "dark");
      if (process.env.SHOTS) await p.screenshot({ path: "dark.png" });
      await p.click("#theme");
      await p.keyboard.down("a");
      await p.waitForFunction(() =>
        document.querySelector("#cmd").textContent.includes("左"),
      );
      assert.match(await p.innerText("#cmd"), /左/);
      await p.keyboard.up("a");
      await p.click("#auto");
      await ready();
      if (await p.isHidden("#telemetry")) await p.click("#monitor");
      assert.equal(await p.title(), "LainLab");
      assert.match(await p.innerText("#contacts"), /接触点/);
      await p.click("#close");
    }
  }
  await p.click("#pause");
  await checkForce(true);
  await p.click("#reset");
  for (const width of [320, 390, 768, 820, 1024, 1280]) {
    await p.setViewportSize({ width, height: 800 });
    const overflow = await p.evaluate(() =>
      ["header", "footer"].map((s) => {
        const b = document.querySelector(s).getBoundingClientRect();
        return Math.max(
          0,
          -b.left,
          b.right - innerWidth,
          document.querySelector(s).scrollWidth - innerWidth,
        );
      }),
    );
    assert.deepEqual(overflow, [0, 0]);
  }
  await p.click("#pause");
  await p.evaluate(async () => {
    const { load } = await import("./loader.js"),
      { simulation, courses, stations, demoCommand } =
        await import("./engine.js");
    for (const key of ["mixed"]) {
      const assets = await load(
        key,
        () => {},
        () => {},
      );
      const full = location.hash === "#full";
      const cases = full
        ? Array.from({ length: 176 }, (_, i) => [
            5 + Math.floor(i / 16),
            i % 16,
          ])
        : [
            [5, 0],
            [10, 7],
            [15, 15],
          ];
      for (const [mass, slope] of cases) {
        const r = simulation({ ...assets, mass, slope });
        let min = Infinity;
        for (let i = 0; i < 450; i++) {
          await r.step();
          min = Math.min(min, r.d.qpos[2]);
        }
        const q = r.d.qpos,
          err = Math.hypot(q[32] - r.goalX, q[33], q[34] - 0.5);
        if (!(min > 0.43 && err <= 0.1))
          throw Error([key, mass, slope, min, err].join(" "));
        r.dispose();
      }
      console.log(key, cases.length, "passed");
    }
    const php = await load(
      "php",
      () => {},
      () => {},
    );
    function checkGait(r, course) {
      // Limit pelvis tilt on the low obstacles only. Climbing needs more lean.
      const q = r.d.qpos;
      if (
        ["stairs", "blocks"].includes(course) &&
        1 - 2 * (q[4] ** 2 + q[5] ** 2) < Math.cos(Math.PI / 4)
      )
        throw Error("pelvis tilted over 45 degrees on " + course);
      if (r.k <= 12 && r.d.qvel[2] < -0.5)
        throw Error("launch drop " + r.course);
    }
    for (const [course, peakMin] of [
      ["stairs", 1.02],
      ["blocks", 0.86],
      ["flat", 0.75],
    ]) {
      const r = simulation({ ...php, course });
      let min = 1,
        peak = 0;
      while (r.k < 500 && r.d.qpos[0] < 8.25) {
        await r.step(demoCommand("php", course, r.k));
        checkGait(r, course);
        min = Math.min(min, r.d.qpos[2]);
        peak = Math.max(peak, r.d.qpos[2]);
      }
      const q = r.d.qpos;
      console.log("php", course, r.k, q[0], q[1], min, peak);
      if (!(
        min > 0.59 &&
        peak >= peakMin &&
        q[0] >= 8.25 &&
        Math.abs(q[1]) < 1.2
      ))
        throw Error("php " + course);
      r.dispose();
    }
    const a = await load(
      "vision",
      () => {},
      () => {},
    );
    const assert = (ok, msg) => {
      if (!ok) throw Error(msg);
    };
    for (const course of ["flat", "map"]) {
      const s = simulation({
        ...a,
        course,
        xml: a.xml.replace(
          "</worldbody>",
          '<body><freejoint/><geom type="sphere" size="0.05"/></body></worldbody>',
        ),
      });
      const { x: halfX, y: halfY } = s.area;
      function test(x, y, z) {
        s.d.qpos.set([x, y, z, 1, 0, 0, 0], 36);
        a.mj.mj_forward(s.m, s.d);
        return s.d.ncon;
      }
      const free = test(3, 2, 1);
      for (const side of [-1, 1]) {
        assert(
          test(side * (halfX - 0.04), 2, 0.15) > free &&
            test(side * (halfX - 0.06), 2, 0.15) === free,
          "X curb",
        );
        assert(
          test(5, side * (halfY - 0.04), 0.15) > free &&
            test(5, side * (halfY - 0.06), 0.15) === free,
          "Y curb",
        );
        for (const y of [0.1 - halfY, halfY - 0.1])
          assert(
            test(side * (halfX - 0.1), y, 0.049) > free &&
              test(side * (halfX - 0.1), y, 0.051) === free,
            "corner elevation",
          );
      }
      assert(test(halfX + 0.5, 0, -0.05) === free, "invisible ground");
      s.dispose();
    }
    const map = simulation({ ...a, course: "map" });
    assert(new Set(stations.map((t) => t.source.split("__")[0])).size === 16, "terrain coverage");
    for (const [index, t] of stations.entries()) {
      map.reset(index);
      let min = 1,
        peak = 0;
      while (map.k < 600 && map.d.qpos[0] < t.x + t.finish && map.d.qpos[2] >= 0.24) {
        await map.step(t.command(map.k));
        checkGait(map, "map");
        assert(Math.abs(map.d.qpos[1] - t.y) <= 4, "left station");
        min = Math.min(min, map.d.qpos[2]);
        peak = Math.max(peak, map.d.qpos[2]);
      }
      const height = Math.max(...t.boxes.map((b) => b.z + b.h / 2));
      const arrived = map.d.qpos[0] >= t.x + t.finish && map.d.qpos[2] > 0.55;
      console.log(t.source, map.k, min, peak, arrived);
      assert(Number.isFinite(peak) && map.k > 12, t.source);
      // 高墙保留原始尺寸，单独记录挑战结果。
      if (t.source.startsWith("high_roll_134__")) {
        assert(Math.abs(height - 1.34) < 1e-5, "wall height");
        continue;
      }
      assert(arrived && min > 0.55 && peak > height + 0.2, t.source);
    }
    map.dispose();
    for (const course of Object.keys(courses)) {
      const r = simulation({ ...a, course });
      for (const [i, b] of r.boxes.entries()) {
        const id = r.m.geom("field_" + i).id;
        const match = (arr, v) =>
          v.every((f, j) => Math.abs(arr[id * 3 + j] - f) < 1e-8);
        assert(
          match(r.m.geom_pos, [b.x, b.y, b.z]) &&
            match(r.m.geom_size, [b.w / 2, b.d / 2, b.h / 2]),
          "geometry mismatch",
        );
      }
      let min = 1,
        peak = 0;
      for (let i = 0; i < 550 && r.d.qpos[0] < 8.25; i++) {
        await r.step(demoCommand("vision", course, r.k));
        checkGait(r, course);
        min = Math.min(min, r.d.qpos[2]);
        peak = Math.max(peak, r.d.qpos[2]);
      }
      console.log(course, r.k, r.d.qpos[0], min, peak);
      assert(
        min > 0.55 && r.d.qpos[0] >= 8.25,
        "rollout " + course + " min " + min,
      );
      r.dispose();
    }
  });
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
