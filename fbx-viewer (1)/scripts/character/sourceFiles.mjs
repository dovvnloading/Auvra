// Readers for the source files the character kit is built from: Wavefront meshes, shape deltas
// (one vertex and offset per line), add-on fittings (three body vertices, their weights and an
// offset per add-on vertex, plus the body vertices an add-on hides) and material settings.
import fs from 'node:fs';
import zlib from 'node:zlib';

const readText = (file) => {
  const bytes = fs.readFileSync(file);
  return (file.endsWith('.gz') ? zlib.gunzipSync(bytes) : bytes).toString('utf8');
};

/** Positions, texture coordinates and polygons (with their group) of a Wavefront file. */
export const readMesh = (file) => {
  const positions = [];
  const uvs = [];
  const faces = [];
  let group = '';
  for (const line of readText(file).split(/\r?\n/)) {
    if (line.startsWith('v ')) {
      const [, x, y, z] = line.trim().split(/\s+/);
      positions.push(Number(x), Number(y), Number(z));
    } else if (line.startsWith('vt ')) {
      const [, u, v] = line.trim().split(/\s+/);
      uvs.push(Number(u), Number(v));
    } else if (line.startsWith('g ')) {
      group = line.slice(2).trim();
    } else if (line.startsWith('f ')) {
      const corners = line.trim().split(/\s+/).slice(1);
      faces.push({
        vertices: corners.map((corner) => Number(corner.split('/')[0]) - 1),
        uvs: corners.map((corner) => {
          const uv = corner.split('/')[1];
          return uv ? Number(uv) - 1 : -1;
        }),
        group,
      });
    }
  }
  return { positions: Float64Array.from(positions), uvs: Float64Array.from(uvs), faces };
};

/** The vertices a shape moves and how far, as written (decimetres). */
export const readShape = (file) => {
  const indices = [];
  const offsets = [];
  for (const line of readText(file).split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields.length !== 4 || fields[0].startsWith('#')) continue;
    indices.push(Number(fields[0]));
    offsets.push(Number(fields[1]), Number(fields[2]), Number(fields[3]));
  }
  return { indices: Int32Array.from(indices), offsets: Float64Array.from(offsets) };
};

/**
 * An add-on's fitting: for each of its vertices, three body vertices, their weights and an offset
 * scaled per axis by how far apart two reference vertices are now against then; and the body
 * vertices it hides.
 */
export const readFitting = (file) => {
  const fitting = { name: '', mesh: '', material: '', depth: 0, scales: {}, anchors: [], hidden: [] };
  let section = '';
  for (const raw of readText(file).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const fields = line.split(/\s+/);
    if (/^[a-z_]/i.test(fields[0])) {
      const [key, ...rest] = fields;
      if (key === 'verts') section = 'anchors';
      else if (key === 'delete_verts') section = 'hidden';
      else if (key === 'name') fitting.name = rest.join(' ');
      else if (key === 'obj_file') fitting.mesh = rest.join(' ');
      else if (key === 'material') fitting.material = rest.join(' ');
      else if (key === 'z_depth') fitting.depth = Number(rest[0]);
      else if (key === 'x_scale' || key === 'y_scale' || key === 'z_scale') {
        fitting.scales[key[0]] = { from: Number(rest[0]), to: Number(rest[1]), length: Number(rest[2]) };
      }
      continue;
    }
    if (section === 'anchors') {
      if (fields.length === 1) {
        const vertex = Number(fields[0]);
        fitting.anchors.push({ vertices: [vertex, vertex, vertex], weights: [1, 0, 0], offset: [0, 0, 0] });
      } else {
        const numbers = fields.map(Number);
        fitting.anchors.push({ vertices: numbers.slice(0, 3), weights: numbers.slice(3, 6), offset: numbers.slice(6, 9) });
      }
    } else if (section === 'hidden') {
      for (let at = 0; at < fields.length;) {
        if (fields[at + 1] === '-') {
          for (let vertex = Number(fields[at]); vertex <= Number(fields[at + 2]); vertex += 1) fitting.hidden.push(vertex);
          at += 3;
        } else {
          fitting.hidden.push(Number(fields[at]));
          at += 1;
        }
      }
    }
  }
  return fitting;
};

/** A material file's settings, each key to its words. */
export const readMaterial = (file) => {
  const settings = {};
  for (const raw of readText(file).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [key, ...rest] = line.split(/\s+/);
    settings[key] = rest;
  }
  return settings;
};
