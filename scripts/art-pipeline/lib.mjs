import fs from 'node:fs';
import crypto from 'node:crypto';

export const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
export const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const limits = read(new URL('./art-limits.json', import.meta.url));

export function loadSpec(id) {
  if (!/^[A-Za-z0-9_-]+$/.test(id ?? '')) throw new Error('assetId 格式錯誤');
  const spec = read(`assets/specs/${id}.json`);
  if (spec.assetId !== id) throw new Error('assetId 不符');
  if (!spec.art) throw new Error('spec 缺 art 欄位');
  if (!limits[spec.art.category]) throw new Error(`未知類別: ${spec.art.category}`);
  return spec;
}

export function imageSize(b) {
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47)
    return { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 28 && b.subarray(0, 8).toString('hex') === 'ab4b5458203230bb')
    return { type: 'ktx2', width: b.readUInt32LE(20), height: b.readUInt32LE(24) };
  if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { type: 'webp', width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return { type: 'webp', width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ')
      return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length > 4 && b.readUInt16BE(0) === 0xffd8) {
    for (let at = 2; at + 9 < b.length;) {
      if (b[at] !== 0xff) { at++; continue; }
      const m = b[at + 1];
      if (m === 0xff) { at++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m))
        return { type: 'jpeg', width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) };
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  throw new Error('無法辨識圖片格式');
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++)
    out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}
function local(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1], [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1
  ];
}

function parseGlb(file) {
  const b = fs.readFileSync(file);
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(4) !== 2)
    throw new Error(`${file} 不是 glTF 2.0 GLB`);
  if (b.readUInt32LE(8) !== b.length) throw new Error(`${file} 長度不符，檔案可能損壞`);
  let json, bin;
  for (let at = 12; at + 8 <= b.length;) {
    const size = b.readUInt32LE(at), type = b.readUInt32LE(at + 4), body = b.subarray(at + 8, at + 8 + size);
    if (type === 0x4e4f534a) json = JSON.parse(body.toString('utf8'));
    else if (type === 0x004e4942) bin = body;
    at += 8 + size;
  }
  if (!json) throw new Error(`${file} 缺 JSON`);
  return { json, bin };
}

export function inspectGlb(file, ignoredNode) {
  const { json, bin } = parseGlb(file), errors = [], warnings = [];
  const nodes = json.nodes ?? [], accessors = json.accessors ?? [], world = new Map();
  const visit = (i, parent) => {
    const matrix = multiply(parent, local(nodes[i]));
    world.set(i, matrix);
    for (const child of nodes[i].children ?? []) visit(child, matrix);
  };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(root, IDENTITY);

  function skinMatrix(skin) {
    const joint = world.get(skin.joints[0]) ?? IDENTITY;
    if (skin.inverseBindMatrices === undefined) return joint;
    const a = accessors[skin.inverseBindMatrices], view = json.bufferViews?.[a.bufferView];
    if (!bin || !view || view.extensions || a.componentType !== 5126) {
      warnings.push('無法讀取綁定矩陣，角色尺寸可能不準');
      return IDENTITY;
    }
    const at = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return multiply(joint, Array.from({ length: 16 }, (_, i) => bin.readFloatLE(at + i * 4)));
  }

  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0, drawCalls = 0;
  for (const [i, matrix] of world) {
    const node = nodes[i];
    if (node.mesh === undefined || (ignoredNode && node.name === ignoredNode)) continue;
    const m = node.skin === undefined ? matrix : skinMatrix(json.skins[node.skin]);
    for (const p of json.meshes[node.mesh].primitives) {
      const pos = accessors[p.attributes.POSITION], mode = p.mode ?? 4;
      if (!pos?.min || !pos?.max) { errors.push(`${node.name ?? i} 缺 POSITION 範圍`); continue; }
      const count = p.indices === undefined ? pos.count : accessors[p.indices].count;
      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
      drawCalls++;
      if (p.attributes.NORMAL === undefined) warnings.push(`${node.name ?? i} 缺法線`);
      const material = json.materials?.[p.material];
      if (!material) warnings.push(`${node.name ?? i} 沒有材質`);
      else if (/"(baseColor|metallicRoughness|normal|occlusion|emissive)Texture"/.test(JSON.stringify(material))
        && p.attributes.TEXCOORD_0 === undefined) errors.push(`${node.name ?? i} 有貼圖但缺 UV`);
      const scale = pos.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[pos.componentType] ?? 1 : 1;
      for (let c = 0; c < 8; c++) {
        const v = [0, 1, 2].map(k => (c >> k & 1 ? pos.max[k] : pos.min[k]) / scale);
        for (let r = 0; r < 3; r++) {
          const value = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r];
          min[r] = Math.min(min[r], value);
          max[r] = Math.max(max[r], value);
        }
      }
    }
  }
  if (!triangles) errors.push('場景中沒有三角面');

  const textures = [];
  for (const [i, image] of (json.images ?? []).entries()) {
    try {
      let data;
      if (image.bufferView !== undefined) {
        const view = json.bufferViews[image.bufferView], at = view.byteOffset ?? 0;
        data = bin.subarray(at, at + view.byteLength);
      } else if (image.uri?.startsWith('data:')) data = Buffer.from(image.uri.split(',')[1], 'base64');
      else throw new Error('貼圖未內嵌');
      textures.push({ name: image.name ?? `image_${i}`, ...imageSize(data) });
    } catch (e) { errors.push(`貼圖 ${image.name ?? i}: ${e.message}`); }
  }
  const clips = {};
  for (const [i, a] of (json.animations ?? []).entries())
    clips[a.name ?? `animation_${i}`] = Math.max(0, ...a.samplers.map(s => accessors[s.input].max?.[0] ?? 0));

  return { errors, warnings: [...new Set(warnings)], triangles, drawCalls, min, max,
    size: max.map((v, i) => v - min[i]), materials: json.materials?.length ?? 0, textures, clips,
    bones: Math.max(0, ...(json.skins ?? []).map(s => s.joints.length)),
    nodeNames: nodes.map(n => n.name).filter(Boolean), requiredExtensions: json.extensionsRequired ?? [] };
}
