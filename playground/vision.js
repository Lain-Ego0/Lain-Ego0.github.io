// Optical-axis depth in training units. Rays use camera +X forward, +Y left, +Z up.
export function depthCamera({ camera: c, capsules: cap }, boxes) {
  const count = c.width * c.height,
    rays = new Float64Array(3 * count),
    world = rays.slice(),
    cos = new Float64Array(count);
  const co = Math.cos(c.pitch),
    si = Math.sin(c.pitch);
  for (let i = 0; i < count; i++) {
    const y = (c.center[0] - (i % c.width) - 0.5) / c.focal[0],
      z = (c.center[1] - Math.floor(i / c.width) - 0.5) / c.focal[1];
    const k = (cos[i] = 1 / Math.hypot(1, y, z));
    rays.set([(co + si * z) * k, y * k, (-si + co * z) * k], 3 * i);
  }
  return ({ xmat: R, xpos: P }) => {
    function point(id, [x, y, z]) {
      const a = id * 9;
      return [0, 1, 2].map(
        (i) =>
          P[3 * id + i] +
          R[a + 3 * i] * x +
          R[a + 3 * i + 1] * y +
          R[a + 3 * i + 2] * z,
      );
    }
    const [ox, oy, oz] = point(c.body, c.pos),
      a = c.body * 9,
      dist = new Float32Array(count);
    dist.fill(100);
    for (let j = 0; j < world.length; j += 3) {
      const x = rays[j],
        y = rays[j + 1],
        z = rays[j + 2];
      world[j] = R[a] * x + R[a + 1] * y + R[a + 2] * z;
      world[j + 1] = R[a + 3] * x + R[a + 4] * y + R[a + 5] * z;
      world[j + 2] = R[a + 6] * x + R[a + 7] * y + R[a + 8] * z;
    }
    for (const b of boxes) {
      let x = b.x - ox,
        y = b.y - oy,
        z = b.z - oz;
      const co = Math.cos(b.yaw || 0),
        si = Math.sin(b.yaw || 0);
      if (b.yaw) [x, y] = [co * x + si * y, co * y - si * x];
      if (Math.abs(x) > b.w / 2 + 5 || Math.abs(y) > b.d / 2 + 5) continue;
      for (let i = 0, j = 0; i < count; i++, j += 3) {
        const u = 1 / (co * world[j] + si * world[j + 1] || 1e-12),
          v = 1 / (co * world[j + 1] - si * world[j] || 1e-12),
          w = 1 / (world[j + 2] || 1e-12);
        const dx = (Math.abs(u) * b.w) / 2,
          dy = (Math.abs(v) * b.d) / 2,
          dz = (Math.abs(w) * b.h) / 2;
        const near = Math.max(x * u - dx, y * v - dy, z * w - dz, 0);
        if (
          near < dist[i] &&
          near <= Math.min(x * u + dx, y * v + dy, z * w + dz)
        )
          dist[i] = near;
      }
    }
    // Limbs occlude the depth image. Intersect each finite cylinder and both end caps.
    cap.bodies.forEach((id, index) => {
      const A = point(id, cap.start[index]),
        B = point(id, cap.end[index]);
      const [x, y, z] = [ox - A[0], oy - A[1], oz - A[2]],
        u = B[0] - A[0],
        v = B[1] - A[1],
        w = B[2] - A[2];
      const len = u * u + v * v + w * w,
        dot = x * u + y * v + z * w,
        r = cap.radius[index],
        cc = x * x + y * y + z * z - r * r,
        end = cc + len - 2 * dot;
      for (let i = 0, j = 0; i < count; i++, j += 3) {
        const dx = world[j],
          dy = world[j + 1],
          dz = world[j + 2],
          h = u * dx + v * dy + w * dz,
          f = x * dx + y * dy + z * dz;
        const a = len - h * h,
          b = len * f - dot * h,
          D = b * b - a * (len * cc - dot * dot);
        if (D >= 0 && a > 1e-12) {
          const t = (-b - Math.sqrt(D)) / a,
            along = dot + t * h;
          if (t >= 0 && along >= 0 && along <= len && t < dist[i]) dist[i] = t;
        }
        if (f < 0 && f * f >= cc)
          dist[i] = Math.min(dist[i], Math.max(0, -f - Math.sqrt(f * f - cc)));
        const l = f - h;
        if (l < 0 && l * l >= end)
          dist[i] = Math.min(dist[i], Math.max(0, -l - Math.sqrt(l * l - end)));
      }
    });
    for (let i = 0; i < count; i++)
      dist[i] =
        (Math.min(c.far, Math.max(c.near, dist[i] * cos[i])) - c.near) /
          (c.far - c.near) -
        0.5;
    return dist;
  };
}
