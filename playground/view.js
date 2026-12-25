import { stations } from "./engine.js";

export function viewer(T, mount) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  mount.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(38, 1, 0.035, 90);
  let dark, primary;
  camera.up.set(0, 0, 1);
  const orbit = new T.OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.minDistance = 1.4;
  orbit.maxDistance = 32;
  orbit.maxPolarAngle = Math.PI * 0.485;
  const world = new T.Group(),
    sun = new T.DirectionalLight(0xfff9ec, 2.15);
  sun.position.set(4, -5, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -12,
    right: 12,
    bottom: -12,
    top: 12,
    near: 0.1,
    far: 35,
  });
  sun.shadow.normalBias = 0.006;
  sun.shadow.bias = -0.00025;
  scene.add(
    world,
    sun,
    sun.target,
    new T.HemisphereLight(0xeaf3ff, 0xa9b7c3, 1.85),
  );
  function resize() {
    const { clientWidth: w, clientHeight: h } = mount;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  new ResizeObserver(() => {
    resize();
    if (sim) home();
  }).observe(mount);
  function surface(w, h, paint, scale = 100) {
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    paint(c.getContext("2d"), c.width, c.height, scale);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  }
  const mat = (color, map = null) =>
    new T.MeshStandardMaterial({ color, map, roughness: 0.73 });
  function ground(state) {
    const field = state.area;
    // Grid and distance marks share a single top face with the floor, in metres.
    return mat(
      0xffffff,
      surface(field.x * 2, field.y * 2, (ctx, w, h, s) => {
        ctx.fillStyle = dark ? "#34373d" : "#d7dbe1";
        ctx.fillRect(0, 0, w, h);
        ctx.translate(w / 2, h / 2);
        for (let i = -field.x; i <= field.x; i += field.pitch) {
          ctx.fillStyle = Number.isInteger(i)
            ? dark
              ? "#525761"
              : "#b1bac6"
            : dark
              ? "#41454d"
              : "#c4cbd4";
          ctx.fillRect(i * s - 1, -h / 2, 2, h);
          if (Math.abs(i) <= field.y) ctx.fillRect(-w / 2, i * s - 1, w, 2);
        }
        ctx.textAlign = "center";
        if (state.map) {
          ctx.fillStyle = primary;
          for (const sign of [-1, 0, 1]) {
            ctx.fillRect(sign * 12 * s - 2, -h / 2, 4, h);
            ctx.fillRect(-w / 2, sign * 8 * s - 2, w, 4);
          }
          stations.forEach(({ x, y, finish, approach }, i) => {
            ctx.save();
            ctx.translate((x - approach) * s, -y * s);
            ctx.font = "bold 48px monospace";
            ctx.fillText(String(i + 1).padStart(2, "0") + " →", 0, 2 * s);
            ctx.fillRect(-2, -1.35 * s, 4, 2.7 * s);
            for (let j = -3; j < 3; j += 0.2)
              ctx.fillRect((finish + approach) * s - 2, j * s, 4, 10);
            ctx.font = "bold 16px monospace";
            for (let j = 1; j < finish + approach; j++) ctx.fillText(j + " m", j * s, 2 * s);
            ctx.restore();
          });
          return;
        }
        ctx.font = "bold 16px monospace";
        for (let i = 1 - field.x; i < field.x; i++) {
          ctx.fillStyle = dark ? "#adb6c1" : "#687688";
          ctx.fillText("x " + i + " m", i * s, 2.26 * s);
          ctx.fillRect(i * s - 1, 2 * s, 2, 9);
        }
        ctx.fillStyle = primary;
        ctx.fillRect(-2, -1.35 * s, 4, 2.7 * s);
        if (!state.vision) {
          const target = state.goalX * s;
          ctx.strokeStyle = primary;
          ctx.lineWidth = 4;
          ctx.setLineDash([10, 6]);
          ctx.strokeRect(target - 45, -45, 90, 90);
          ctx.fillText("GOAL", target, 76);
        }
      }, state.map ? 80 : 100),
    );
  }

  let sim,
    parts = [],
    focus = new T.Vector3();
  function mesh(shape, material, body = 0, offset = null) {
    const obj = new T.Mesh(shape, material);
    obj.castShadow = obj.receiveShadow = true;
    world.add(obj);
    if (body) parts.push({ body, obj, offset });
    return obj;
  }
  // The source STL only supplies the rim and crown. Fit a closed shell
  // beneath them, in millimetres relative to the head mesh origin.
  function headShell(vision) {
    const rings = [
      // height, fore-aft centre, depth radius, width radius
      [374, -3, 15, 23],
      [379, 1, 32, 26],
      [386, 5, 46, 30],
      [396, 4, 54, 36],
      [411, 3, 59, 43],
      [429, 2, 62, 49],
      [447, 1, 64, 52],
      [463, 1, 65, 54],
      [475, 2, 65, 54],
      [486, 3, 61, 50],
      [496, 6, 53, 43],
    ];
    const xyz = [],
      indices = [],
      segments = 64;
    for (const [z, c, rx, ry] of rings) {
      for (let j = 0; j < segments; j++) {
        const a = (2 * Math.PI * j) / segments;
        xyz.push(
          (c + rx * Math.cos(a)) / 1000,
          (ry * Math.sin(a)) / 1000,
          z / 1000,
        );
      }
    }
    const top = (rings.length - 1) * segments;
    for (let j = 0; j < segments; j++) {
      const next = (j + 1) % segments;
      for (let i = 0; i < top; i += segments) {
        const a = i + j,
          b = i + next;
        indices.push(a, b, b + segments, a, b + segments, a + segments);
      }
      if (j > 0 && next !== 0)
        indices.push(0, next, j, top, top + j, top + next);
    }
    const shell = new T.BufferGeometry();
    shell.setAttribute(
      "position",
      new T.BufferAttribute(new Float32Array(xyz), 3),
    );
    shell.setIndex(new T.BufferAttribute(new Uint16Array(indices), 1));
    shell.computeVertexNormals();
    const visor = mat(0x141c27);
    visor.roughness = 0.26;
    mesh(
      shell,
      visor,
      vision ? 17 : 14,
      new T.Vector3(0.0039635, 0, vision ? -0.044 : -0.054),
    );
  }
  let vertices, mass;
  function recolor() {
    const style = getComputedStyle(document.documentElement);
    primary = style.getPropertyValue("--primary").trim();
    dark = document.documentElement.dataset.theme === "dark";
    scene.background = new T.Color(style.getPropertyValue("--bg-body").trim());
    const state = sim;
    for (const obj of world.children) {
      obj.geometry.dispose();
      for (const m of [].concat(obj.material)) {
        m.map?.dispose();
        m.dispose();
      }
    }
    world.clear();
    parts = [];

    world.rotation.y = -state.angle;
    for (const b of state.boxes) {
      const color =
        b.kind === "floor" ? 0xb4bfca : b.kind === "edge" ? 0x465b6a : 0x345f90;
      const materials = Array.from({ length: 6 }, () => mat(color));
      materials[4].dispose();
      materials[4] =
        b.kind === "floor"
          ? ground(state)
          : mat(b.kind === "edge" ? primary : 0x85b3ec);
      const obj = mesh(new T.BoxGeometry(b.w, b.d, b.h), materials);
      obj.rotation.z = b.yaw || 0;
      obj.position.set(b.x, b.y, b.z);
      obj.castShadow = b.kind !== "floor";
    }
    for (let i = 0; i < vertices.length;) {
      const [id, shade, n, k] = vertices.subarray(i, i + 4);
      i += 4;
      const geo = new T.BufferGeometry();
      geo.setAttribute(
        "position",
        new T.BufferAttribute(vertices.subarray(i, i + 3 * n), 3),
      );
      i += 3 * n;
      geo.setIndex(
        new T.BufferAttribute(
          Uint16Array.from(vertices.subarray(i, i + 3 * k)),
          1,
        ),
      );
      i += 3 * k;
      geo.computeVertexNormals();
      mesh(geo, mat(shade > 0.45 ? 0xe2e7ec : 0x222c36), id);
    }
    headShell(state.vision);
    if (!state.vision) {
      for (const id of [20, 26]) {
        mesh(
          new T.BoxGeometry(0.018, 0.1, 0.13),
          mat(primary),
          id,
          new T.Vector3(0.012, 0, 0),
        );
        mesh(
          new T.CylinderGeometry(0.016, 0.016, 0.035, 32).rotateZ(Math.PI / 2),
          mat(0x374757),
          id - 1,
          new T.Vector3(0.135, 0, 0),
        );
        // The axle bridges the wrist and the rotating push plate at its hinge.
        mesh(
          new T.CylinderGeometry(0.017, 0.017, 0.055, 32),
          mat(0x45515c),
          id,
        );
      }
      const label = surface(
        0.9,
        1,
        (ctx, w, h) => {
          ctx.fillStyle = "#df8842";
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#af5924";
          ctx.fillRect(0, 0, w, 15);
          ctx.fillRect(0, h - 15, w, 15);
          ctx.fillStyle = "#432918";
          ctx.font = "bold 48px monospace";
          ctx.textAlign = "center";
          ctx.fillText(mass + " kg", w / 2, h / 2 + 16);
        },
        320,
      );
      mesh(
        new T.BoxGeometry(0.9, 0.9, 1),
        Array.from({ length: 6 }, (_, i) =>
          i === 2 || i === 3 ? mat(0xffffff, label) : mat(0xe9a363),
        ),
        27,
      );
    }
  }
  function setup(state, meshData, kg) {
    sim = state;
    vertices = meshData;
    mass = kg;
    recolor();
    home();
  }
  function target() {
    const q = sim.d.qpos;
    return new T.Vector3(
      q[0] + (sim.vision ? 0.42 : 0.47),
      q[1],
      0.58,
    ).applyQuaternion(world.quaternion);
  }
  function home() {
    focus = target();
    orbit.target.copy(focus);
    const r = Math.max(
      1,
      Math.min(1.85, 0.82 / camera.aspect),
      Math.min(1.8, 510 / mount.clientHeight),
    );
    camera.position
      .copy(focus)
      .add(
        (sim.vision
          ? new T.Vector3(-2.38, -3.15, 1.5)
          : new T.Vector3(-1.6, -4.05, 1.35)
        ).multiplyScalar(r),
      );
    orbit.update();
  }
  function draw() {
    const p = sim.d.xpos,
      q = sim.d.xquat;
    for (const { body: i, obj, offset } of parts) {
      obj.position.fromArray(p, 3 * i);
      obj.quaternion.set(q[4 * i + 1], q[4 * i + 2], q[4 * i + 3], q[4 * i]);
      if (offset)
        obj.position.add(offset.clone().applyQuaternion(obj.quaternion));
    }
    const next = target();
    {
      const delta = next.clone().sub(focus);
      camera.position.add(delta);
      orbit.target.add(delta);
    }
    sun.target.position.copy(next);
    sun.position.copy(next).add(new T.Vector3(4, -5, 10));
    focus = next;
    orbit.update();
    renderer.render(scene, camera);
    drawForce();
  }
  // MuJoCo applies xfrc_applied at the body centre of mass in simulation coordinates.
  const canvas = renderer.domElement,
    overlay = document.getElementById("force"),
    vector = document.getElementById("vector"),
    label = overlay.querySelector("output");
  let drag = null;
  function release() {
    drag = null;
    orbit.enabled = true;
    overlay.hidden = true;
    if (sim) sim.d.xfrc_applied.fill(0);
  }
  function drawForce() {
    if (!drag) return;
    const applied = new T.Vector3().fromArray(
      sim.d.xfrc_applied,
      6 * sim.pelvis,
    );
    const magnitude = applied.length();
    overlay.hidden = magnitude < 0.01;
    if (overlay.hidden) return;
    const origin = new T.Vector3()
      .fromArray(sim.d.xipos, 3 * sim.pelvis)
      .applyQuaternion(world.quaternion)
      .project(camera);
    const v = applied
      .applyQuaternion(world.quaternion)
      .applyQuaternion(camera.quaternion.clone().invert());
    const w = mount.clientWidth,
      h = mount.clientHeight,
      x = ((1 + origin.x) * w) / 2,
      y = ((1 - origin.y) * h) / 2;
    const angle = Math.atan2(-v.y, v.x);
    const len = Math.min(w * 0.38, Math.hypot(v.x, v.y)),
      neck = Math.max(0, len - 14);
    vector.setAttribute(
      "transform",
      "translate(" + x + " " + y + ") rotate(" + (angle * 180) / Math.PI + ")",
    );
    vector.firstElementChild.setAttribute(
      "d",
      "M0 -3 H" + neck + " V-9 L" + len + " 0 " + neck + " 9 V3 H0 Z",
    );
    label.textContent = magnitude.toFixed(1) + " N";
    label.style.left =
      Math.min(w - 44, Math.max(44, x + len * Math.cos(angle))) + "px";
    label.style.top =
      Math.min(
        h - 18,
        Math.max(
          18,
          y + len * Math.sin(angle) + (Math.sin(angle) > 0.1 ? 24 : -24),
        ),
      ) + "px";
  }
  canvas.addEventListener(
    "pointerdown",
    (ev) => {
      if (
        !sim ||
        drag ||
        (!ev.shiftKey &&
          document.getElementById("forceMode").getAttribute("aria-pressed") !==
            "true")
      )
        return;
      drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
      orbit.enabled = false;
      canvas.setPointerCapture(ev.pointerId);
    },
    true,
  );
  canvas.addEventListener("pointermove", (ev) => {
    if (drag?.id !== ev.pointerId) return;
    const v = new T.Vector3(ev.clientX - drag.x, drag.y - ev.clientY, 0)
      .clampLength(0, 160)
      .applyQuaternion(camera.quaternion)
      .applyQuaternion(world.quaternion.clone().invert());
    sim.d.xfrc_applied.set(v.toArray(), 6 * sim.pelvis);
    drawForce();
  });
  for (const key of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(key, (e) => {
      if (e.pointerId === drag?.id) release();
    });
  window.addEventListener("blur", release);
  return { setup, recolor, draw, home, release };
}
