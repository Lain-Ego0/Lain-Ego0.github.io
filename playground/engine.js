import { depthCamera } from "./vision.js";
export const field = { x: 10, y: 8, pitch: 0.5, edge: 0.12 };
const arena = { ...field, x: 18, y: 12 };
const box = (x, y, z, w, d, h, kind = "step") => ({ x, y, z, w, d, h, kind });
function boundary({ x, y, edge: e }) {
  const floor = box(0, 0, -0.1, 2 * x, 2 * y, 0.2, "floor");
  const perimeter = [-1, 1].flatMap((s) => [
    box(s * (x + e / 2), 0, 0.15, e, 2 * y, 0.3, "edge"),
    box(0, s * (y + e / 2), 0.15, 2 * (x + e), e, 0.3, "edge"),
  ]);
  return [floor, ...perimeter];
}
export const courses = {
  flat: [],
  step: [box(2.5, 0, 0.1, 1.2, 3, 0.2)],
  stairs: [1, 2, 3, 4, 3, 2, 1].map((n, i) =>
    box(2.35 + i * 0.55, 0, n * 0.055, 0.55, 3, n * 0.11),
  ),
  blocks: [
    box(2.35, 0, 0.065, 0.6, 2.4, 0.13),
    box(4.85, 0, 0.125, 1.2, 2.4, 0.25),
    box(7.35, 0, 0.09, 0.6, 2.4, 0.18),
  ].map((b) => ({ ...b, h: b.h * 0.65, z: b.z * 0.65 })),
  wall: [box(3.35, 0, 0.225, 1.2, 2.8, 0.45)],
};
// PHP5 training geometry in local coordinates, with source file and variant.
const php5 = {
  // low_step__forward_walk1.2s_step0s.npz [4]
  low_step: [
    {
      x: 1.7971911430358887,
      y: -0.010240700095891953,
      z: 0.17617365717887878,
      w: 0.8775826096534729,
      d: 0.7470588088035583,
      h: 0.35234731435775757,
      yaw: 1.5726134462419676,
      kind: "step",
    },
  ],
  // high_step__run_forward_0.6s_step0s.npz [4]
  high_step: [
    {
      x: 3.1867096424102783,
      y: 0.12198279798030853,
      z: 0.17617365717887878,
      w: 1.0353645086288452,
      d: 0.7470588088035583,
      h: 0.35234731435775757,
      yaw: -4.534958680057312,
      kind: "step",
    },
  ],
  // low_climb_76__forward_walk0.6s_step0.7s.npz [6]
  low_climb_76: [
    {
      x: 1.941475749015808,
      y: -0.008453295566141605,
      z: 0.381910115480423,
      w: 1.2305501699447632,
      d: 0.7164165377616882,
      h: 0.763820230960846,
      yaw: 4.73124331444861,
      kind: "step",
    },
    {
      x: 2.247246265411377,
      y: 0.19769813120365143,
      z: 0.381910115480423,
      w: 1.4447921514511108,
      d: 0.7164165377616882,
      h: 0.763820230960846,
      yaw: -4.579159619279469,
      kind: "step",
    },
  ],
  // high_climb_76__run_forward_0.6s_step0s.npz [0]
  high_climb_76: [
    {
      x: 3.253603458404541,
      y: 0.18329836428165436,
      z: 0.381910115480423,
      w: 1.1870553493499756,
      d: 0.42984992265701294,
      h: 0.763820230960846,
      yaw: -4.678984448213634,
      kind: "step",
    },
    {
      x: 3.471994638442993,
      y: 0.32117241621017456,
      z: 0.381910115480423,
      w: 1.2550994157791138,
      d: 0.7164165377616882,
      h: 0.763820230960846,
      yaw: -1.6539819432355065,
      kind: "step",
    },
  ],
};
// Control steps at 50 Hz. Give the first support leg time to load before running.
export function demoCommand(key, course, k) {
  if (key === "php") return k < 25 ? 1 : 6;
  if (course === "stairs" && k < 20) return 1;
  if (course === "blocks" && k < 12) return 1;
  return ["wall", "flat"].includes(course) ? 1 : 6;
}
export const stations = [
  ["步行上台", php5.low_step, 1],
  ["跑步上台", php5.high_step, 6],
  ["走跑攀爬", php5.low_climb_76, 1],
  ["跑步攀爬", php5.high_climb_76, 6],
  ["平地移动", courses.flat, 1],
  ["45 cm 高台", courses.wall, 1],
  ["四级台阶", courses.stairs, 6],
  ["连续障碍", courses.blocks, 6],
  ["20 cm 矮台", courses.step, 6],
].map(([title, boxes, cmd], i) => ({
  title,
  boxes,
  x: -16 + 12 * (i % 3),
  y: 8 - 8 * Math.floor(i / 3),
  finish: boxes === courses.blocks ? 8.25 : 7.4,
  command: (k) => {
    if (boxes === courses.stairs) return demoCommand("vision", "stairs", k);
    if (boxes === courses.blocks) return demoCommand("vision", "blocks", k);
    return boxes === php5.low_climb_76 && k >= 50 ? 6 : cmd;
  },
}));
const mapBoxes = stations.flatMap(({ x, y, boxes }) =>
  boxes.map((b) => ({ ...b, x: x + b.x, y: y + b.y })),
);
const inverse = ([w, x, y, z]) => [w, -x, -y, -z];
const diff = (a, b) => a.map((n, i) => n - b[i]);
const mul = ([a, b, c, d], [w, x, y, z]) => [
  a * w - b * x - c * y - d * z,
  a * x + b * w + c * z - d * y,
  a * y + c * w + d * x - b * z,
  a * z + d * w + b * y - c * x,
];
const rotate = (q, v) => mul(mul(q, [0, ...v]), inverse(q)).slice(1);
function rotvec([w, x, y, z]) {
  const n = Math.max(1e-8, Math.hypot(x, y, z)),
    k = ((w < 0 ? -2 : 2) * Math.atan2(n, Math.abs(w))) / n;
  return [x * k, y * k, z * k];
}
function torso(q) {
  const r = q.slice(3, 7),
    t = q[19] / 2;
  return [
    rotate(r, [-0.0039635, 0, 0.054]).map((v, i) => v + q[i]),
    mul(r, [Math.cos(t), 0, 0, Math.sin(t)]),
  ];
}
// PushMimic has two unactuated palm hinges. Q indexes the 23 driven joints in qpos.
const Q = Array.from({ length: 23 }, (_, i) => (i < 18 ? 7 + i : 8 + i));
function pushing(q, v, prev, ref, gravity) {
  const [p, r] = torso(q),
    [rp, rr] = torso(ref.subarray(1)),
    base = inverse(q.slice(3, 7)),
    inv = inverse(r);
  return Float32Array.from([
    ...Q.map((i) => q[i]),
    ...Q.map((i) => v[i - 1] * 0.1),
    ...rotate(base, v.slice(0, 3)),
    ...v.slice(3, 6).map((x) => x * 0.25),
    ...rotate(base, gravity),
    ...prev,
    ...rotate(inv, diff(q.slice(32, 35), p)),
    ...rotvec(mul(inv, q.slice(35, 39))),
    ...rotate(inv, v.slice(31, 34)),
    ...rotate(inv, rotate(q.slice(35, 39), v.slice(34, 37))),
    ...Q.map((i) => ref[i + 1]),
    ...Q.map((i) => ref[i + 39] * 0.1),
    ...rotate(inv, diff(rp, p)),
    ...rotvec(mul(inv, rr)),
  ]);
}
function geometry(b, i) {
  return `<geom name="field_${i}" type="box" quat="${Math.cos((b.yaw || 0) / 2)} 0 0 ${Math.sin((b.yaw || 0) / 2)}" pos="${b.x} ${b.y} ${b.z}" size="${b.w / 2} ${b.d / 2} ${b.h / 2}" friction="${b.kind === "step" ? 0.9 : 1} .005 .0001"/>`;
}
export function simulation({
  mj,
  ort,
  net,
  key = "vision",
  xml,
  meta,
  ref,
  course = "flat",
  mass = 15,
  slope = 15,
}) {
  const vision = !!meta;
  const angle = vision ? 0 : (slope * Math.PI) / 180,
    g = [-Math.sin(angle), 0, -Math.cos(angle)];
  // Physics runs in slope coordinates. The viewer rotates the entire world back.
  const map = vision && course === "map",
    area = map ? arena : field;
  const boxes = [
    ...boundary(area),
    ...(map ? mapBoxes : vision ? courses[course] : []),
  ];
  xml = xml.replace(
    "<worldbody>",
    "<worldbody>" + boxes.map(geometry).join(""),
  );
  if (!vision)
    xml = xml.replace(
      /(<geom name="crate"[^>]*mass=")[^"]+/,
      (_, start) => start + mass,
    );
  const m = mj.MjModel.from_xml_string(xml);
  m.opt.gravity.set(g.map((x) => 9.81 * x));
  const d = new mj.MjData(m);
  const camera = vision ? depthCamera(meta, boxes) : null;
  const history = vision ? new Float32Array(93 * 10) : null;
  let k = 0,
    last = new Float32Array(m.nu),
    depth = null;
  const frames = [];
  function reset(index = 0) {
    mj.mj_resetData(m, d);
    if (vision) {
      if (map) d.qpos.set([stations[index].x, stations[index].y]);
      depth = null;
      d.qpos.set(meta.default_joint_pos, 7);
      d.qpos[2] = 0.757; // G1 soles just above the flat start pad.
      meta.joint_actuator.forEach(
        (a, i) => (d.ctrl[a] = meta.default_joint_pos[i]),
      );
    } else {
      d.qpos.set(ref.subarray(1, 40));
      d.qvel.set(ref.subarray(40, 77));
    }
    k = 0;
    last.fill(0);
    frames.length = 0;
    mj.mj_forward(m, d);
  }
  const tensor = (a, ...size) => new ort.Tensor("float32", a, [1, ...size]);
  function observe(command) {
    const q = d.qpos,
      v = d.qvel;
    if (!vision)
      return { obs: tensor(pushing(q, v, last, ref.subarray(k * 77), g), 142) };
    const obs = [
      ...rotate(inverse(q.slice(3, 7)), [0, 0, -1]),
      ...v.slice(3, 6),
      ...meta.default_joint_pos.map((p, i) => q[i + 7] - p),
      ...v.slice(6),
      ...last,
    ];
    frames.push(camera(d));
    if (frames.length > 4) frames.shift();
    depth = frames[0];
    const one = new Float32Array(15);
    one[command] = 1;
    if (key === "php") {
      const r = d.xmat.subarray(17 * 9); // torso
      const state = Float32Array.from([
        ...last,
        ...obs.slice(3, 64),
        -r[6],
        -r[7],
        -r[8],
        ...one,
      ]);
      return { state: tensor(state, 108), depth_image: tensor(depth, 58, 87) };
    }
    if (!k) for (let i = 0; i < 10; i++) history.set(obs, i * 93);
    else {
      history.copyWithin(0, 93);
      history.set(obs, 837);
    }
    return {
      history: tensor(history, 10, 93),
      depth: tensor(depth, 5046),
      command: tensor(one, 15),
    };
  }
  async function step(command = 0) {
    if (!vision && k >= 450) reset();
    const result = await net.run(observe(command));
    last = (result.action ?? result.actions).data;
    if (!last.every(Number.isFinite)) throw Error("策略输出异常");
    if (vision)
      meta.joint_actuator.forEach(
        (a, i) =>
          (d.ctrl[a] =
            meta.default_joint_pos[i] +
            (key === "php" ? 1 : meta.action_scale[i]) * last[i]),
      );
    else
      Q.forEach((j, i) => {
        const id = m.actuator_trnid[2 * i] * 2;
        d.ctrl[i] = Math.max(
          m.jnt_range[id],
          Math.min(
            m.jnt_range[id + 1],
            ref[(k + 1) * 77 + j + 1] + 0.25 * last[i],
          ),
        );
      });
    for (let i = 0; i < 4; i++) mj.mj_step(m, d);
    // mj_step integrates qpos after computing body transforms. Sync camera and torso gravity.
    if (vision) mj.mj_kinematics(m, d);
    k++;
  }
  reset();
  return {
    m,
    d,
    vision,
    key,
    course,
    area,
    map,
    angle,
    boxes,
    startX: ref?.[33],
    goalX: ref?.[450 * 77 + 33],
    step,
    reset,
    pelvis: m.jnt_bodyid[0],
    get k() {
      return k;
    },
    get depth() {
      return depth;
    },
    get action() {
      return last;
    },
    dispose() {
      d.delete();
      m.delete();
    },
  };
}
