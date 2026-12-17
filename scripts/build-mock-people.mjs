#!/usr/bin/env node
/**
 * Cuts the CC0 characters of KayKit Adventurers into the parts our stand-in people are put together from
 * (src/editor/people): each limb, head, hat and tool on its own, standing at ease, with its palette texture turned into
 * vertex colours and a note of whose colour each is, so that cloth, hair and skin can be dyed for any people.
 *
 *   git clone --depth 1 https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 <dir>
 *   npm run build:mock-people -- <dir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { MOCK_PEOPLE_SCHEMA, ROLE } from '../src/editor/people/PeopleParts.js';

const OUTPUT = 'public/assets/people/kaykit-adventurers';
const CHARACTERS = 'addons/kaykit_character_pack_adventures/Characters/gltf';
/** Share of the triangles kept, and the error allowed in getting there. */
const KEEP = 0.5, ERROR = 0.035;
const COLUMNS = 8, ROWS = 4;
const POSE = 'Idle';

/** Palette swatches, as `column,row`, whose colour is the wearer's. All others keep their own. */
const DYED = {
  Knight: { '0,0': ROLE.skin, '1,0': ROLE.hair, '0,1': ROLE.trim, '2,2': ROLE.trim },
  Barbarian: { '0,0': ROLE.skin, '1,0': ROLE.hair, '0,1': ROLE.cloth, '1,1': ROLE.cloth, '2,2': ROLE.trim },
  Mage: { '0,0': ROLE.skin, '1,0': ROLE.hair, '0,1': ROLE.cloth, '1,1': ROLE.cloth, '2,1': ROLE.trim, '7,1': ROLE.trim, '1,2': ROLE.trim, '7,2': ROLE.skin },
  Rogue: { '0,0': ROLE.skin, '1,0': ROLE.hair, '0,1': ROLE.cloth, '1,1': ROLE.trim, '7,1': ROLE.own },
  Rogue_Hooded: { '0,0': ROLE.skin, '1,0': ROLE.hair, '0,1': ROLE.cloth, '1,1': ROLE.trim },
};
/** What is taken from each model, by the name of its node, and what we call it. */
const LIMBS = { Body: 'body', ArmLeft: 'armLeft', ArmRight: 'armRight', LegLeft: 'legLeft', LegRight: 'legRight' };
const PARTS = {
  Knight: { Head: 'head', Cape: 'cape', Helmet: 'helmet', '1H_Sword': 'sword', Round_Shield: 'roundShield', Rectangle_Shield: 'towerShield' },
  Barbarian: { Head: 'head', Cape: 'cape', Hat: 'bearHood', '1H_Axe': 'axe', '2H_Axe': 'greatAxe', Mug: 'mug' },
  Mage: { Head: 'head', Cape: 'cape', Hat: 'widebrim', Spellbook: 'book', '2H_Staff': 'staff', '1H_Wand': 'wand' },
  Rogue: { Head: 'head', Cape: 'cape', Knife: 'knife', '2H_Crossbow': 'crossbow' },
  Rogue_Hooded: { Head_Hooded: 'hood' },
};
/** Held things are kept in the frame of the hand that holds them. */
const HELD = new Set(['sword', 'roundShield', 'towerShield', 'axe', 'greatAxe', 'mug', 'book', 'staff', 'wand', 'knife', 'crossbow']);

const matrixOf = (node) => new THREE.Matrix4().fromArray(node.getWorldMatrix());

/** Puts the skeleton in the first frame of a clip. */
function pose(document, name) {
  const clip = document.getRoot().listAnimations().find((animation) => animation.getName() === name);
  for (const channel of clip.listChannels()) {
    const value = channel.getSampler().getOutput().getElement(0, []), node = channel.getTargetNode();
    ({ translation: () => node.setTranslation(value), rotation: () => node.setRotation(value), scale: () => node.setScale(value) })[channel.getTargetPath()]?.();
  }
}

async function colours(document) {
  const { data, info: { width, height, channels } } = await sharp(document.getRoot().listTextures()[0].getImage()).raw().toBuffer({ resolveWithObject: true });
  return (u, v) => {
    const x = Math.min(width - 1, Math.max(0, Math.floor(u * width))), y = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
    return [0, 1, 2].map((channel) => data[(y * width + x) * channels + channel] / 255);
  };
}

/** A swatch's middle brightness, which a dyed colour is set against. */
const linear = (value) => new THREE.Color().setRGB(value, value, value, THREE.SRGBColorSpace).r;
const luma = (rgb) => linear(rgb[0]) * 0.2126 + linear(rgb[1]) * 0.7152 + linear(rgb[2]) * 0.0722;

function extract(read, node, model, frame) {
  const mesh = node.getMesh(), skin = node.getSkin(), positions = [], normals = [], tints = [], indices = [];
  const joints = skin?.listJoints().map((joint, index) => matrixOf(joint).multiply(new THREE.Matrix4().fromArray(skin.getInverseBindMatrices().getElement(index, []))));
  const rigid = matrixOf(node), inverse = frame?.clone().invert();
  for (const primitive of mesh.listPrimitives()) {
    const get = (name) => primitive.getAttribute(name), base = positions.length / 3;
    const position = get('POSITION'), normal = get('NORMAL'), uv = get('TEXCOORD_0'), joint = get('JOINTS_0'), weight = get('WEIGHTS_0');
    for (let v = 0; v < position.getCount(); v += 1) {
      const matrix = new THREE.Matrix4();
      if (joints) {
        const ids = joint.getElement(v, []), shares = weight.getElement(v, []);
        matrix.elements.fill(0);
        ids.forEach((id, slot) => joints[id].elements.forEach((value, cell) => { matrix.elements[cell] += value * shares[slot]; }));
      } else matrix.copy(rigid);
      if (inverse) matrix.premultiply(inverse);
      positions.push(...new THREE.Vector3(...position.getElement(v, [])).applyMatrix4(matrix));
      normals.push(...new THREE.Vector3(...normal.getElement(v, [])).transformDirection(matrix));
      const [u, w] = uv.getElement(v, []), column = Math.min(COLUMNS - 1, Math.floor(u * COLUMNS)), row = Math.min(ROWS - 1, Math.floor(w * ROWS));
      const rgb = read(u, w), role = DYED[model][`${column},${row}`] ?? ROLE.own;
      if (role === ROLE.own) tints.push(...rgb, role);
      else {
        const shade = Math.min(1, 0.5 * Math.sqrt(luma(rgb) / luma(read((column + 0.4) / COLUMNS, (row + 0.5) / ROWS))));
        tints.push(shade, shade, shade, role);
      }
    }
    for (let i = 0; i < primitive.getIndices().getCount(); i += 1) indices.push(base + primitive.getIndices().getScalar(i));
  }
  return { positions, normals, tints, indices };
}

/** Fewer triangles, keeping the edges between colours. */
function simplified({ positions, normals, tints, indices }) {
  const count = positions.length / 3, attributes = new Float32Array(count * 7);
  for (let v = 0; v < count; v += 1) attributes.set([...normals.slice(v * 3, v * 3 + 3), ...tints.slice(v * 4, v * 4 + 4)], v * 7);
  const target = Math.floor(indices.length / 3 * KEEP) * 3;
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(indices), new Float32Array(positions), 3, attributes, 7, [0.2, 0.2, 0.2, 1, 1, 1, 3], null, target, ERROR);
  const remap = new Map(), take = (index) => { if (!remap.has(index)) remap.set(index, remap.size); return remap.get(index); };
  const out = Array.from(kept, take), order = [...remap.keys()];
  const pick = (list, size) => order.flatMap((index) => list.slice(index * size, index * size + size));
  return { positions: pick(positions, 3), normals: pick(normals, 3), tints: pick(tints, 4), indices: out };
}

async function main(root) {
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), chunks = [], parts = {};
  let size = 0;
  const write = (array) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength), at = size;
    chunks.push(bytes, Buffer.alloc((4 - bytes.length % 4) % 4));
    size += bytes.length + (4 - bytes.length % 4) % 4;
    return at;
  };
  for (const [model, own] of Object.entries(PARTS)) {
    const document = await io.read(path.join(root, CHARACTERS, `${model}.glb`));
    pose(document, POSE);
    const read = await colours(document), nodes = new Map(document.getRoot().listNodes().map((node) => [node.getName(), node]));
    const wanted = { ...(model === 'Rogue_Hooded' ? {} : LIMBS), ...own };
    for (const [source, name] of Object.entries(wanted)) {
      const node = nodes.get(`${model}_${source}`) ?? nodes.get(source) ?? nodes.get(`${model.split('_')[0]}_${source}`);
      const held = HELD.has(name) ? matrixOf(nodes.get('handslot.r')) : null;
      // A shield hangs from the other hand.
      const frame = /Shield/.test(name) ? matrixOf(nodes.get('handslot.l')) : held;
      const part = simplified(extract(read, node, model, frame));
      const key = Object.values(LIMBS).includes(name) || ['head', 'cape'].includes(name) ? `${model.toLowerCase()}.${name}` : name;
      parts[key] = {
        vertices: part.positions.length / 3, indices: part.indices.length,
        position: write(new Float32Array(part.positions)), normal: write(Int8Array.from(part.normals.flatMap((value, index) => (index % 3 === 2 ? [value, 0] : [value])), (value) => Math.round(value * 127))),
        tint: write(Uint8Array.from(part.tints, (value, index) => (index % 4 === 3 ? value : Math.round(value * 255)))), index: write(new Uint16Array(part.indices)),
      };
    }
    if (model === 'Knight') {
      for (const hand of ['l', 'r']) parts[`hand.${hand}`] = { matrix: matrixOf(nodes.get(`handslot.${hand}`)).elements.map((value) => Number(value.toFixed(5))) };
      for (const joint of ['upperarm.l', 'upperarm.r', 'upperleg.l', 'upperleg.r', 'head']) parts[`joint.${joint}`] = { at: new THREE.Vector3().setFromMatrixPosition(matrixOf(nodes.get(joint))).toArray().map((value) => Number(value.toFixed(4))) };
    }
  }
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(`${OUTPUT}.bin`, Buffer.concat(chunks));
  fs.writeFileSync(`${OUTPUT}.json`, `${JSON.stringify({ schema: MOCK_PEOPLE_SCHEMA, source: 'KayKit Adventurers 1.0 by Kay Lousberg, CC0 1.0', bytes: size, parts }, null, 1)}\n`);
  for (const [name, { indices }] of Object.entries(parts)) if (indices) console.log(name.padEnd(22), indices / 3, 'triangles');
  console.log(`${(size / 1024).toFixed(0)} KB`);
}

await main(process.argv[2] ?? (() => { throw new Error('Give the folder the KayKit pack was cloned into.'); })());
