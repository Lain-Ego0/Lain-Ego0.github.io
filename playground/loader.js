const bytes = new Map(),
  sessions = new Map();
let runtime, manifest;
export async function load(key, progress, stage) {
  manifest ??= await fetch("./manifest.json", { cache: "no-cache" }).then((r) =>
    r.json(),
  );
  const vision = key !== "mixed",
    type = vision ? "vision" : "push";
  const names = [
    "mujoco.js",
    "mujoco.wasm",
    "ort.js",
    "ort.wasm",
    "three.js",
    type + ".xml",
    type + ".bin",
    vision ? type + ".json" : "reference.bin",
    key + ".onnx",
  ];
  // The manifest counts compressed bytes, including responses without Content-Length.
  const pending = names.filter((n) => !bytes.has(n));
  let current = 0,
    total = pending.reduce((acc, n) => acc + manifest[n][0], 0);
  progress(0, total);
  const abort = new AbortController();
  try {
    await Promise.all(
      pending.map(async (n) => {
        const [size, hash] = manifest[n];
        const r = await fetch("./assets/" + n + ".gz.bin?v=" + hash, {
          signal: abort.signal,
        });
        if (!r.ok) throw Error(n + " HTTP " + r.status);
        const data = new Uint8Array(size),
          reader = r.body.getReader();
        let off = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          data.set(value, off);
          off += value.length;
          current += value.length;
          progress(current, total);
        }
        if (off !== size) throw Error(n + " 下载不完整");
        bytes.set(n, data);
      }),
    );
  } catch (err) {
    abort.abort();
    throw err;
  }
  if (!window.DecompressionStream)
    throw Error("浏览器不支持 gzip 解压，请更新浏览器");
  stage("解压仿真资源");
  const unpack = async (n) =>
    new Response(
      new Blob([bytes.get(n)])
        .stream()
        .pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  async function module(name) {
    const url = URL.createObjectURL(
      new Blob([await unpack(name + ".js")], { type: "text/javascript" }),
    );
    try {
      return await import(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (!runtime) {
    const [m, ort, T, wasmBinary, ortBinary] = await Promise.all([
      module("mujoco"),
      module("ort"),
      module("three"),
      unpack("mujoco.wasm"),
      unpack("ort.wasm"),
    ]);
    stage("初始化 MuJoCo 物理引擎");
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = ortBinary;
    const mj = await m.default({
      locateFile: (n) => n,
      wasmBinary: new Uint8Array(wasmBinary),
    });
    runtime = { mj, ort, T };
  }
  if (!sessions.has(key)) {
    stage("创建 ONNX 推理会话");
    const model = await unpack(key + ".onnx");
    const session = await runtime.ort.InferenceSession.create(
      new Uint8Array(model),
      { executionProviders: ["wasm"] },
    );
    sessions.set(key, session);
  }
  stage("准备 G1 模型与碰撞场景");
  const [scene, mesh, info] = await Promise.all([
    unpack(type + ".xml"),
    unpack(type + ".bin"),
    unpack(vision ? type + ".json" : "reference.bin"),
  ]);
  const decode = (b) => new TextDecoder().decode(b);
  return {
    ...runtime,
    key,
    net: sessions.get(key),
    xml: decode(scene),
    mesh: new Float32Array(mesh),
    ...(vision
      ? { meta: JSON.parse(decode(info)) }
      : { ref: new Float32Array(info) }),
  };
}
