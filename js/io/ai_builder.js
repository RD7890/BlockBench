//AI Builder
// Paste a simple JSON spec (written by an AI) -> Blockbench builds the model,
// textures and animations. See AI_BUILDER.md for the spec format.

const FACE_SHADE = {up: 1.18, down: 0.68, north: 1, south: 0.86, east: 0.92, west: 0.8};
const FACES = ['north', 'east', 'south', 'west', 'up', 'down'];
const FACE_ALIAS = {front: 'north', back: 'south', top: 'up', bottom: 'down'};
const MAX_TEXTURE_WIDTH = 1024;
const MAX_TEXTURE_HEIGHT = 4096;
const MAX_BONE_DEPTH = 64;

class SpecError extends Error {}

function normFace(face) {
	face = String(face || '').toLowerCase();
	return FACE_ALIAS[face] || face;
}

function newId() {
	const s4 = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1);
	return s4() + s4() + '-' + s4() + '-' + s4() + '-' + s4() + '-' + s4() + s4() + s4();
}
function nextPow2(n) {
	let p = 16;
	while (p < n) p *= 2;
	return p;
}
function parseColor(c, fallback = '#808080') {
	if (typeof c !== 'string') return fallback;
	c = c.trim();
	if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
	if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)) return c;
	return fallback;
}
function shadeColor(hex, factor) {
	hex = parseColor(hex);
	let ch = [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.substr(i, 2), 16) * factor))));
	return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join('');
}
function vec(v, fallback = [0, 0, 0]) {
	if (!Array.isArray(v)) return fallback.slice();
	return [0, 1, 2].map(i => Number(v[i]) || 0);
}
function isNum(v) {
	return (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
}
function isVec3(v) {
	return Array.isArray(v) && v.length >= 3 && isNum(v[0]) && isNum(v[1]) && isNum(v[2]);
}
function isHexColor(c) {
	return typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c.trim());
}
// Same rule as Blockbench's box UV: sizes are floored (Cube.size(undefined, true)), inflate is ignored
function boxSize(from, to) {
	return [0, 1, 2].map(i => Math.max(0, Math.floor(Math.abs(to[i] - from[i]) + 0.0000001)));
}
// Box-UV layout for a cube of size [w,h,d] with offset [u,v].
// Mirrors Blockbench's own box UV math (including the east/west swap for mirrored cubes), so
// painted regions always match where Blockbench maps each face.
// Returns {face: {uv: [x1, y1, x2, y2], rect: [x, y, w, h]}}
function boxFaceLayout(u, v, size, mirror) {
	let [w, h, d] = size;
	let list = {
		east: {from: [0, d], size: [d, h]},
		west: {from: [d + w, d], size: [d, h]},
		up: {from: [d + w, d], size: [-w, -d]},
		down: {from: [d + 2 * w, 0], size: [-w, d]},
		south: {from: [2 * d + w, d], size: [w, h]},
		north: {from: [d, d], size: [w, h]},
	};
	if (mirror) {
		for (let face in list) {
			list[face].from[0] += list[face].size[0];
			list[face].size[0] *= -1;
		}
		let east = list.east;
		list.east = list.west;
		list.west = east;
	}
	let result = {};
	for (let face of FACES) {
		let f = list[face];
		let uv = [f.from[0] + u, f.from[1] + v, f.from[0] + f.size[0] + u, f.from[1] + f.size[1] + v];
		let x = Math.min(uv[0], uv[2]), y = Math.min(uv[1], uv[3]);
		result[face] = {uv, rect: [x, y, Math.abs(uv[2] - uv[0]), Math.abs(uv[3] - uv[1])]};
	}
	return result;
}
function asArray(v) {
	return Array.isArray(v) ? v : [];
}
function stubCanvas(w, h) {
	let ctx = {fillStyle: '', imageSmoothingEnabled: false, fillRect() {}, getImageData() {return {data: new Uint8ClampedArray(0)}}, putImageData() {}};
	return {width: w, height: h, getContext: () => ctx, toDataURL: () => ''};
}
// Turns #hex, rgb()/rgba(), "transparent" and CSS color names into #rrggbb(aa). Returns null if invalid.
function normalizeColorString(c, color_ctx) {
	if (typeof c !== 'string') return null;
	c = c.trim();
	if (isHexColor(c)) return parseColor(c);
	if (c.toLowerCase() === 'transparent') return '#00000000';
	let m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
	if (m) {
		let to_hex = n => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');
		let hex = '#' + to_hex(m[1]) + to_hex(m[2]) + to_hex(m[3]);
		if (m[4] !== undefined) hex += to_hex(Number(m[4]) * 255);
		return hex;
	}
	if (/^[a-z]+$/i.test(c) && color_ctx) {
		try {
			color_ctx.fillStyle = '#010203';
			color_ctx.fillStyle = c.toLowerCase();
			let value = color_ctx.fillStyle;
			if (/^#[0-9a-f]{6}$/i.test(value) && (value.toLowerCase() !== '#010203' || c.toLowerCase() === '#010203')) return value;
		} catch (err) {}
	}
	return null;
}
function seededRandom(seed) {
	let s = (seed >>> 0) || 1;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

// Accepts common AI mistakes: top-level array, a wrapper key around the real spec, alias keys
function normalizeSpec(spec, notes) {
	if (Array.isArray(spec)) {
		notes.push('Top-level array was treated as "cubes"');
		spec = {cubes: spec};
	}
	if (!spec || typeof spec !== 'object') throw new SpecError('Spec must be a JSON object');
	const looksLikeSpec = o => o && typeof o === 'object' && !Array.isArray(o) && (o.bones || o.groups || o.parts || o.cubes || o.elements);
	if (!looksLikeSpec(spec)) {
		for (let key in spec) {
			if (looksLikeSpec(spec[key])) {
				notes.push(`Used "${key}" as the model root`);
				spec = Object.assign({name: key}, spec[key]);
				break;
			}
		}
	}
	return spec;
}

/**
 * Convert an AI spec to a .bbmodel JSON object.
 * @param spec the parsed spec
 * @param createCanvas function (w, h) => canvas-like (default: DOM canvas)
 * @param options {dry: true} validates and counts without painting (fast, used for the live check)
 * @returns {{model: object, warnings: string[], notes: string[], stats: object}}
 */
export function buildModelFromSpec(spec, createCanvas, options = {}) {
	const dry = !!options.dry;
	createCanvas = createCanvas || ((w, h) => Object.assign(document.createElement('canvas'), {width: w, height: h}));
	const warnings = [];
	const notes = [];
	spec = normalizeSpec(spec, notes);

	// 1. Collect cubes (depth-first) and build outliner
	const elements = [];
	const cube_infos = []; // {cube, element, size}
	const bone_by_name = {};
	const used_cube_names = new Set();
	const used_bone_names = new Set();
	const dup_cube_names = new Set();
	const swapped_cubes = [];
	const fractional_cubes = [];
	const flat_cubes = [];
	let cube_counter = 0;

	function uniqueName(name, fallback, set) {
		name = String(name || fallback);
		let result = name, i = 2;
		while (set.has(result)) result = name + '_' + i++;
		set.add(result);
		return result;
	}
	function makeCube(c, bone_pivot) {
		cube_counter++;
		if (!c || typeof c !== 'object' || Array.isArray(c)) {
			warnings.push(`Cube #${cube_counter} skipped: it is not an object`);
			return null;
		}
		let label = c.name ? `"${c.name}"` : `#${cube_counter}`;
		let from_in = c.from, to_in = c.to;
		// Bedrock style: origin + size
		if (!isVec3(from_in) && isVec3(c.origin) && isVec3(c.size)) {
			from_in = vec(c.origin);
			to_in = [0, 1, 2].map(i => from_in[i] + Number(c.size[i]));
		} else if (isVec3(from_in) && !isVec3(to_in) && isVec3(c.size)) {
			to_in = [0, 1, 2].map(i => Number(from_in[i]) + Number(c.size[i]));
		}
		if (!isVec3(from_in) || !isVec3(to_in)) {
			warnings.push(`Cube ${label} skipped: it needs "from" and "to" as [x, y, z] numbers`);
			return null;
		}
		let a = vec(from_in), b = vec(to_in);
		if (a.some((v, i) => v > b[i])) swapped_cubes.push(label);
		let from = a.map((v, i) => Math.min(v, b[i]));
		let to = a.map((v, i) => Math.max(v, b[i]));
		let size = boxSize(from, to);
		if ([0, 1, 2].some(i => Math.abs((to[i] - from[i]) - Math.round(to[i] - from[i])) > 0.000001)) fractional_cubes.push(label);
		if (size.filter(v => v == 0).length >= 2) flat_cubes.push(label);

		let rotation = vec(c.rotation);
		let has_rot = rotation.some(v => v);
		let center = [0, 1, 2].map(i => (from[i] + to[i]) / 2);
		if (c.name && used_cube_names.has(String(c.name))) dup_cube_names.add(String(c.name));
		let element = {
			type: 'cube',
			name: uniqueName(c.name, 'cube', used_cube_names),
			uuid: newId(),
			from, to,
			origin: isVec3(c.pivot) ? vec(c.pivot) : (has_rot ? center : bone_pivot.slice()),
			rotation,
			inflate: Number(c.inflate) || 0,
			color: Number.isInteger(c.color) ? c.color : 0,
			box_uv: true,
			mirror_uv: !!c.mirror,
			uv_offset: [0, 0],
			export: c.export !== false,
			visibility: c.visible !== false,
			autouv: 0,
			faces: {},
		};
		elements.push(element);
		cube_infos.push({cube: c, element, size, requested_name: c.name ? String(c.name) : ''});
		return element;
	}
	function makeNode(b, parent_pivot, depth = 0) {
		if (!b || typeof b !== 'object' || Array.isArray(b)) {
			warnings.push('A bone entry was skipped: it is not an object');
			return null;
		}
		if (depth > MAX_BONE_DEPTH) {
			warnings.push(`Bone "${b.name || '?'}" skipped: nesting is deeper than ${MAX_BONE_DEPTH} levels`);
			return null;
		}
		let pivot = isVec3(b.pivot) ? vec(b.pivot) : parent_pivot.slice();
		let requested = String(b.name || 'bone');
		if (used_bone_names.has(requested)) warnings.push(`Duplicate bone name "${requested}" was renamed; animations will only target the first one`);
		let group = {
			name: uniqueName(requested, 'bone', used_bone_names),
			uuid: newId(),
			origin: pivot,
			rotation: vec(b.rotation),
			color: Number.isInteger(b.color) ? b.color : 0,
			export: true,
			isOpen: true,
			visibility: true,
			children: [],
		};
		if (!bone_by_name[requested]) bone_by_name[requested] = group;
		if (!bone_by_name[group.name]) bone_by_name[group.name] = group;
		for (let c of asArray(b.cubes || b.elements)) {
			let element = makeCube(c, pivot);
			if (element) group.children.push(element.uuid);
		}
		for (let child of asArray(b.children || b.bones || b.groups || b.parts)) {
			let node = makeNode(child, pivot, depth + 1);
			if (node) group.children.push(node);
		}
		return group;
	}
	const outliner = [];
	for (let c of asArray(spec.cubes || spec.elements)) {
		let element = makeCube(c, [0, 0, 0]);
		if (element) outliner.push(element.uuid);
	}
	for (let b of asArray(spec.bones || spec.groups || spec.parts)) {
		let node = makeNode(b, [0, 0, 0]);
		if (node) outliner.push(node);
	}
	if (!elements.length) throw new SpecError('No valid cubes found. Add "bones" with "cubes" (each cube needs "from" and "to"), or a top-level "cubes" array.');
	if (dup_cube_names.size) warnings.push(`Duplicate cube names were renamed (name_2, name_3...): ${[...dup_cube_names].slice(0, 5).join(', ')}. Texture ops that use such a name only hit the first cube. Use unique names.`);
	if (swapped_cubes.length) warnings.push(`${swapped_cubes.length} cube(s) had "from" larger than "to" and were corrected (${swapped_cubes.slice(0, 4).join(', ')}${swapped_cubes.length > 4 ? '...' : ''})`);
	if (fractional_cubes.length) warnings.push(`${fractional_cubes.length} cube(s) have non-integer sizes (${fractional_cubes.slice(0, 4).join(', ')}${fractional_cubes.length > 4 ? '...' : ''}). Box UV rounds sizes down, so textures can look off. Use integer sizes.`);
	if (flat_cubes.length) warnings.push(`${flat_cubes.length} cube(s) have zero size on two or more axes and will be invisible (${flat_cubes.slice(0, 4).join(', ')})`);
	if (elements.length > 3000) warnings.push(`Very large model (${elements.length} cubes). It may be slow; simplify if possible.`);

	// 2. Auto-pack box UVs (shelf packer, tallest first)
	let size_in = Array.isArray(spec.texture_size) ? spec.texture_size : (spec.texture && spec.texture.size);
	let fixed_size = Array.isArray(size_in) && Number(size_in[0]) > 0 && Number(size_in[1]) > 0;
	let tw = fixed_size ? Math.round(size_in[0]) : 64;
	let th = fixed_size ? Math.round(size_in[1]) : 16;
	if (fixed_size && (tw > MAX_TEXTURE_WIDTH || th > MAX_TEXTURE_HEIGHT)) {
		warnings.push(`texture_size ${tw}x${th} is very large; limited to ${MAX_TEXTURE_WIDTH}x${MAX_TEXTURE_HEIGHT}`);
		tw = Math.min(tw, MAX_TEXTURE_WIDTH);
		th = Math.min(th, MAX_TEXTURE_HEIGHT);
	}

	function pack(width) {
		let manual_w = 0, manual_h = 0;
		let auto = [];
		for (let info of cube_infos) {
			let [w, h, d] = info.size;
			if (Array.isArray(info.cube.uv) && info.cube.uv.length >= 2) {
				info.uv = [Number(info.cube.uv[0]) || 0, Number(info.cube.uv[1]) || 0];
				manual_w = Math.max(manual_w, info.uv[0] + 2 * d + 2 * w);
				manual_h = Math.max(manual_h, info.uv[1] + d + h);
			} else {
				auto.push(info);
			}
		}
		// Auto-packed cubes start below manually placed ones so they never overlap them
		let x = 0, y = manual_h, row_h = 0;
		auto.sort((p, q) => (q.size[1] + q.size[2]) - (p.size[1] + p.size[2]));
		for (let info of auto) {
			let [w, h, d] = info.size;
			let bw = 2 * d + 2 * w, bh = d + h;
			if (x + bw > width && x > 0) {
				x = 0;
				y += row_h;
				row_h = 0;
			}
			info.uv = [x, y];
			x += bw;
			row_h = Math.max(row_h, bh);
		}
		return {w: Math.max(manual_w, ...auto.map(i => i.uv[0] + 2 * i.size[2] + 2 * i.size[0])), h: auto.length ? y + row_h : manual_h};
	}
	if (!fixed_size) {
		let widest = Math.max(...cube_infos.map(i => 2 * i.size[2] + 2 * i.size[0]));
		tw = Math.min(MAX_TEXTURE_WIDTH, nextPow2(Math.max(64, widest)));
		let used = pack(tw);
		// Grow width if too tall relative to width, keeps texture roughly square
		while ((used.h > tw || used.w > tw) && tw < MAX_TEXTURE_WIDTH) {
			tw *= 2;
			used = pack(tw);
		}
		th = Math.min(MAX_TEXTURE_HEIGHT, nextPow2(used.h));
		if (used.h > MAX_TEXTURE_HEIGHT) warnings.push(`The cubes need a texture taller than ${MAX_TEXTURE_HEIGHT}px. Use fewer or smaller cubes.`);
	} else {
		let used = pack(tw);
		if (used.w > tw) {
			let new_w = Math.min(MAX_TEXTURE_WIDTH, nextPow2(used.w));
			warnings.push(`Some cubes (manual "uv") reach x=${used.w}, beyond texture width ${tw}. Width raised to ${new_w}.`);
			tw = new_w;
			used = pack(tw);
		}
		if (used.h > th) {
			let new_h = Math.min(MAX_TEXTURE_HEIGHT, nextPow2(used.h));
			warnings.push(`texture_size ${tw}x${th} is too small for all cubes (needs height ${used.h}). Height raised to ${new_h}; for a tighter fit use a larger texture_size or smaller cubes.`);
			th = new_h;
		}
	}

	for (let info of cube_infos) {
		let layout = boxFaceLayout(info.uv[0], info.uv[1], info.size, info.element.mirror_uv);
		info.rects = {};
		info.element.uv_offset = info.uv.slice();
		for (let face of FACES) {
			info.rects[face] = layout[face].rect;
			info.element.faces[face] = {uv: layout[face].uv, texture: 0};
		}
	}

	// 3. Paint texture
	const canvas = dry ? stubCanvas(tw, th) : createCanvas(tw, th);
	const ctx = canvas.getContext('2d');
	ctx.imageSmoothingEnabled = false;
	let color_ctx = null;
	try {color_ctx = createCanvas(1, 1).getContext('2d');} catch (err) {}
	const color_cache = {};
	const bad_colors = new Set();
	// Returns a normalized color, or `fallback` when the value is missing/invalid (invalid values are reported)
	function color(c, fallback = null) {
		if (c === undefined || c === null || c === '') return fallback;
		let key = typeof c === 'string' ? c : null;
		if (key && color_cache[key]) return color_cache[key];
		let result = normalizeColorString(c, color_ctx);
		if (!result) {
			bad_colors.add(String(typeof c === 'string' ? c : JSON.stringify(c)));
			return fallback;
		}
		if (key) color_cache[key] = result;
		return result;
	}
	let clipped_ops = 0;
	let empty_face_ops = 0;
	// Fills a rectangle. With `bounds` ([x, y, w, h], the cube face) the rectangle is clipped to it.
	function px(x, y, w, h, c, bounds) {
		x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
		if (!Number.isFinite(x + y + w + h) || !c) return;
		if (w < 0) {x += w; w = -w;}
		if (h < 0) {y += h; h = -h;}
		if (bounds) {
			let x1 = Math.max(x, bounds[0]), y1 = Math.max(y, bounds[1]);
			let x2 = Math.min(x + w, bounds[0] + bounds[2]), y2 = Math.min(y + h, bounds[1] + bounds[3]);
			if (x1 !== x || y1 !== y || x2 !== x + w || y2 !== y + h) clipped_ops++;
			x = x1; y = y1; w = x2 - x1; h = y2 - y1;
		}
		if (w <= 0 || h <= 0) return;
		ctx.fillStyle = c;
		ctx.fillRect(x, y, w, h);
	}
	// base paint for every cube
	for (let info of cube_infos) {
		let paint = info.cube.paint;
		let base, per_face = {};
		if (typeof paint === 'string') {
			base = paint;
		} else if (paint && typeof paint === 'object' && !Array.isArray(paint)) {
			base = paint.default ?? paint.all ?? paint.color;
			for (let key in paint) {
				let face = normFace(key);
				if (FACES.includes(face)) per_face[face] = paint[key];
			}
		}
		let base_color = color(base, '#9a9a9a');
		for (let face of FACES) {
			let face_color = per_face[face] !== undefined ? color(per_face[face], null) : null;
			let result = face_color || shadeColor(base_color, FACE_SHADE[face]);
			let [x, y, w, h] = info.rects[face];
			if (w > 0 && h > 0) px(x, y, w, h, result);
		}
	}
	const cube_by_name = {};
	for (let info of cube_infos) {
		if (!cube_by_name[info.element.name]) cube_by_name[info.element.name] = info;
		if (info.requested_name && !cube_by_name[info.requested_name]) cube_by_name[info.requested_name] = info;
	}

	let palette_warned = new Set();
	function runOp(op, bounds, ox = 0, oy = 0) {
		let num = (v, d = 0) => (isNum(v) ? Number(v) : d);
		switch (op.op) {
			case 'fill':
				px(0, 0, tw, th, color(op.color), null);
				break;
			case 'rect':
				px(ox + num(op.x), oy + num(op.y), num(op.w, 1), num(op.h, 1), color(op.color), bounds);
				break;
			case 'pixel':
				px(ox + num(op.x), oy + num(op.y), 1, 1, color(op.color), bounds);
				break;
			case 'pixels': {
				let palette = (op.palette && typeof op.palette === 'object') ? op.palette : {};
				if (!Array.isArray(op.rows)) {
					warnings.push('"pixels" op needs "rows": an array of strings');
					break;
				}
				op.rows.forEach((row, ry) => {
					row = String(row);
					for (let rx = 0; rx < row.length; rx++) {
						let key = row[rx];
						if (key === '.' || key === ' ') continue;
						if (!palette[key]) {
							if (!palette_warned.has(key)) warnings.push(`pixels: palette has no "${key}"`);
							palette_warned.add(key);
							continue;
						}
						px(ox + num(op.x) + rx, oy + num(op.y) + ry, 1, 1, color(palette[key]), bounds);
					}
				});
				break;
			}
			case 'noise': {
				if (dry) break;
				let rand = seededRandom(op.seed ?? 1);
				let amount = Number(op.amount ?? 0.1);
				if (!Number.isFinite(amount)) amount = 0.1;
				let x0 = Math.round(ox + num(op.x)), y0 = Math.round(oy + num(op.y));
				let w = Math.round(num(op.w, bounds ? bounds[2] : tw)), h = Math.round(num(op.h, bounds ? bounds[3] : th));
				let x1 = Math.max(x0, bounds ? bounds[0] : 0, 0), y1 = Math.max(y0, bounds ? bounds[1] : 0, 0);
				let x2 = Math.min(x0 + w, bounds ? bounds[0] + bounds[2] : tw, tw), y2 = Math.min(y0 + h, bounds ? bounds[1] + bounds[3] : th, th);
				if (x2 <= x1 || y2 <= y1) break;
				let image = ctx.getImageData(x1, y1, x2 - x1, y2 - y1);
				let data = image.data;
				for (let i = 0; i < data.length; i += 4) {
					let f = 1 + (rand() * 2 - 1) * amount;
					if (data[i + 3] === 0) continue;
					data[i] = data[i] * f;
					data[i + 1] = data[i + 1] * f;
					data[i + 2] = data[i + 2] * f;
				}
				ctx.putImageData(image, x1, y1);
				break;
			}
			default:
				warnings.push(`Unknown texture op "${op.op}" (use fill, rect, pixel, pixels, noise)`);
		}
	}
	let ops = asArray((spec.texture && spec.texture.ops) || spec.texture_ops);
	for (let op of ops) {
		if (!op || typeof op !== 'object') continue;
		if (['fill', 'rect', 'pixel'].includes(op.op) && (op.color === undefined || op.color === null)) {
			warnings.push(`"${op.op}" op has no "color" and was ignored`);
			continue;
		}
		if (op.cube !== undefined) {
			let info = cube_by_name[op.cube];
			if (!info) {
				let known = Object.keys(cube_by_name).slice(0, 8).join(', ');
				warnings.push(`Texture op references unknown cube "${op.cube}". Known cubes: ${known}${Object.keys(cube_by_name).length > 8 ? '...' : ''}`);
				continue;
			}
			let faces = op.face == 'all' ? FACES : (Array.isArray(op.face) ? op.face : [op.face || 'north']).map(normFace);
			for (let face of faces) {
				let rect = info.rects[face];
				if (!rect) {
					warnings.push(`Unknown face "${face}" (use north/south/east/west/up/down or "all")`);
					continue;
				}
				if (!(rect[2] > 0 && rect[3] > 0)) {
					empty_face_ops++;
					continue;
				}
				runOp(op, rect, rect[0], rect[1]);
			}
		} else {
			runOp(op, null);
		}
	}
	if (clipped_ops) warnings.push(`${clipped_ops} texture operation(s) went beyond their cube face and were clipped. Face sizes: north/south = W x H, east/west = D x H, up/down = W x D.`);
	if (empty_face_ops) warnings.push(`${empty_face_ops} texture operation(s) targeted a face with zero size and were ignored`);
	if (bad_colors.size) warnings.push(`Invalid color value(s) ignored: ${[...bad_colors].slice(0, 5).join(', ')}. Use "#rrggbb".`);
	let source = canvas.toDataURL('image/png');

	// 4. Animations
	const animations = [];
	let keyframe_count = 0;
	for (let anim of asArray(spec.animations)) {
		if (!anim || typeof anim !== 'object') continue;
		let loop = anim.loop === true ? 'loop' : (['once', 'hold', 'loop'].includes(anim.loop) ? anim.loop : 'once');
		let animation = {
			uuid: newId(),
			name: String(anim.name || 'animation'),
			loop,
			override: false,
			length: Number(anim.length) || 1,
			snapping: Number(anim.snapping) || 24,
			selected: false,
			anim_time_update: '',
			blend_weight: '',
			start_delay: '',
			loop_delay: '',
			animators: {},
		};
		let max_time = 0;
		let bad_interp = new Set();
		let bones_in = (anim.bones && typeof anim.bones === 'object') ? anim.bones : {};
		for (let bone_name in bones_in) {
			let group = bone_by_name[bone_name];
			if (!group) {
				let known = Object.keys(bone_by_name).slice(0, 8).join(', ');
				warnings.push(`Animation "${animation.name}": unknown bone "${bone_name}". Known bones: ${known}${Object.keys(bone_by_name).length > 8 ? '...' : ''}`);
				continue;
			}
			let keyframes = [];
			let channels = bones_in[bone_name] || {};
			for (let channel of ['rotation', 'position', 'scale']) {
				let list = asArray(channels[channel]).filter(kf => kf && typeof kf === 'object')
					.sort((p, q) => (Number(p.time) || 0) - (Number(q.time) || 0));
				for (let kf of list) {
					let value = kf.value;
					if (typeof value === 'number') value = [value, value, value];
					if (value !== undefined && !Array.isArray(value)) {
						warnings.push(`Animation "${animation.name}", bone "${bone_name}": a ${channel} keyframe has an invalid "value" (use [x, y, z])`);
						continue;
					}
					let v = Array.isArray(value) ? value : (channel == 'scale' ? [1, 1, 1] : [0, 0, 0]);
					let time = Math.max(0, Number(kf.time) || 0);
					max_time = Math.max(max_time, time);
					if (kf.interp !== undefined && !['linear', 'catmullrom', 'step', 'bezier'].includes(kf.interp)) bad_interp.add(String(kf.interp));
					keyframe_count++;
					keyframes.push({
						uuid: newId(),
						channel,
						time,
						color: -1,
						interpolation: ['linear', 'catmullrom', 'step', 'bezier'].includes(kf.interp) ? kf.interp : 'linear',
						data_points: [{
							x: Number(v[0] ?? (channel == 'scale' ? 1 : 0)),
							y: Number(v[1] ?? (channel == 'scale' ? 1 : 0)),
							z: Number(v[2] ?? (channel == 'scale' ? 1 : 0)),
						}],
					});
				}
			}
			if (keyframes.length) {
				animation.animators[group.uuid] = {name: group.name, type: 'bone', keyframes};
			}
		}
		if (max_time > animation.length + 0.0001) {
			warnings.push(`Animation "${animation.name}": keyframes go up to ${max_time}s but length was ${animation.length}s. Length was extended.`);
			animation.length = max_time;
		}
		if (bad_interp.size) warnings.push(`Animation "${animation.name}": unknown interp ${[...bad_interp].join(', ')} (use linear, catmullrom, step, bezier)`);
		animations.push(animation);
	}

	let name = String(spec.name || 'ai_model');
	let model = {
		meta: {
			format_version: '5.0',
			model_format: 'free',
			box_uv: true,
			creation_time: Math.floor(Date.now() / 1000),
		},
		name,
		model_identifier: '',
		visible_box: [1, 1, 0],
		variable_placeholders: '',
		variable_placeholder_buttons: [],
		unhandled_root_fields: {},
		resolution: {width: tw, height: th},
		elements,
		outliner,
		textures: [{
			path: '',
			name: (spec.texture && spec.texture.name) || (name + '.png'),
			folder: '',
			namespace: '',
			id: '0',
			width: tw,
			height: th,
			uv_width: tw,
			uv_height: th,
			particle: false,
			use_as_default: false,
			layers_enabled: false,
			sync_to_project: '',
			render_mode: 'default',
			render_sides: 'auto',
			frame_time: 1,
			frame_order_type: 'loop',
			frame_order: '',
			frame_interpolate: false,
			visible: true,
			internal: true,
			saved: false,
			uuid: newId(),
			source,
		}],
	};
	if (animations.length) model.animations = animations;
	let stats = {cubes: elements.length, bones: Object.keys(bone_by_name).length ? new Set(Object.values(bone_by_name)).size : 0, animations: animations.length, keyframes: keyframe_count, texture: [tw, th]};
	return {model, warnings, notes, stats};
}

// ---------------------------------------------------------------------------
// Tolerant JSON parsing: AI output often has code fences, chatter around the JSON, comments,
// trailing commas, smart quotes, single quotes, unquoted keys or gets cut off at the token limit.
// ---------------------------------------------------------------------------

const QUOTE_CLOSERS = {
	'"': '"',
	"'": "'\u2018\u2019",
	'\u2018': "'\u2018\u2019",
	'\u2019': "'\u2018\u2019",
	'\u201c': '"\u201c\u201d',
	'\u201d': '"\u201c\u201d',
};

// Finds the first complete top-level {...} or [...] in the text.
// If the text ends early (AI output cut off), the incomplete tail is dropped and brackets are closed.
function extractJSONText(text) {
	text = String(text || '').replace(/^\uFEFF/, '').trim();
	let notes = [];
	// Prefer the largest fenced code block that contains JSON
	let fences = [];
	let fence_regex = /```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)(?:```|$)/g;
	let match;
	while ((match = fence_regex.exec(text)) !== null) {
		if (match[1].search(/[{[]/) != -1) fences.push(match[1]);
		if (match[0].length == 0) fence_regex.lastIndex++;
	}
	if (fences.length) {
		fences.sort((x, y) => y.length - x.length);
		text = fences[0];
	}
	let start = text.search(/[{[]/);
	if (start == -1) throw new SpecError('No JSON found in the pasted text. Paste the JSON object the AI wrote.');

	let stack = [];
	let quote = '', esc = false;
	let safe = null;
	for (let i = start; i < text.length; i++) {
		let c = text[i];
		if (quote) {
			if (esc) esc = false;
			else if (c === '\\') esc = true;
			else if (QUOTE_CLOSERS[quote].includes(c)) quote = '';
			continue;
		}
		if (c === '/' && text[i + 1] === '/') {
			while (i < text.length && text[i] !== '\n') i++;
			continue;
		}
		if (c === '/' && text[i + 1] === '*') {
			let end = text.indexOf('*/', i + 2);
			i = end == -1 ? text.length : end + 1;
			continue;
		}
		if (QUOTE_CLOSERS[c]) {
			quote = c;
		} else if (c === '{' || c === '[') {
			stack.push(c);
		} else if (c === '}' || c === ']') {
			let open = stack.pop();
			// Wrong kind of closing bracket: a real syntax error, not a cut-off. Let JSON.parse report it.
			if ((open === '{' && c !== '}') || (open === '[' && c !== ']') || !open) return {json: text.substring(start, i + 1), notes};
			if (!stack.length) return {json: text.substring(start, i + 1), notes};
		} else if (c === ',') {
			safe = {index: i, stack: stack.slice()};
		}
	}
	// Ran out of text: JSON was cut off
	if (!safe) throw new SpecError('The JSON is incomplete (it ends too early). The AI output was probably cut off; ask it to continue or to make the model smaller.');
	let closers = safe.stack.reverse().map(b => b == '{' ? '}' : ']').join('');
	notes.push('The JSON was cut off (AI output limit?). The incomplete last part was removed and brackets were closed, so the model may be missing parts.');
	return {json: text.substring(start, safe.index) + closers, notes};
}

// Rewrites near-JSON into valid JSON. Keeps line breaks so error line numbers stay close to the original.
function repairJSON(src) {
	let parts = [];
	let notes = new Set();
	let last = '';	// kind of the last emitted token: 'end' (a value just ended), 'open', 'sep' (: or ,) or ''
	let i = 0, n = src.length;
	const push = (str, kind) => {
		parts.push(str);
		if (kind) last = kind;
	};
	const beforeValue = () => {
		if (last === 'end') {
			push(',', 'sep');
			notes.add('Missing commas were added');
		}
	};
	while (i < n) {
		let c = src[i];
		if (/\s/.test(c)) {
			push(c);
			i++;
			continue;
		}
		if (c === '/' && src[i + 1] === '/') {
			while (i < n && src[i] !== '\n') i++;
			notes.add('Comments were removed');
			continue;
		}
		if (c === '/' && src[i + 1] === '*') {
			let end = src.indexOf('*/', i + 2);
			let comment = src.substring(i, end == -1 ? n : end + 2);
			push(comment.replace(/[^\n]/g, ''));
			i = end == -1 ? n : end + 2;
			notes.add('Comments were removed');
			continue;
		}
		if (QUOTE_CLOSERS[c]) {
			beforeValue();
			let closers = QUOTE_CLOSERS[c];
			if (c !== '"') notes.add('Quotes were normalized');
			let str = '';
			i++;
			while (i < n) {
				let ch = src[i];
				if (ch === '\\' && i + 1 < n) {
					let nx = src[i + 1];
					str += (nx === "'" ? "'" : ch + nx);
					i += 2;
					continue;
				}
				if (closers.includes(ch)) {
					i++;
					break;
				}
				if (ch === '"') str += '\\"';
				else if (ch === '\n') str += '\\n';
				else if (ch === '\r') str += '';
				else if (ch === '\t') str += '\\t';
				else str += ch;
				i++;
			}
			push('"' + str + '"', 'end');
			continue;
		}
		if (c === '{' || c === '[') {
			beforeValue();
			push(c, 'open');
			i++;
			continue;
		}
		if (c === '}' || c === ']') {
			// drop a trailing comma
			let held = [];
			while (parts.length && /^\s*$/.test(parts[parts.length - 1])) held.push(parts.pop());
			if (parts.length && parts[parts.length - 1] === ',') {
				parts.pop();
				notes.add('Trailing commas were removed');
			}
			while (held.length) parts.push(held.pop());
			push(c, 'end');
			i++;
			continue;
		}
		if (c === ',' || c === ':') {
			push(c, 'sep');
			i++;
			continue;
		}
		// numbers
		let num_regex = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
		num_regex.lastIndex = i;
		let num = num_regex.exec(src);
		if (num && /[-+.\d]/.test(c)) {
			beforeValue();
			let value = Number(num[0]);
			push(Number.isFinite(value) ? String(value) : '0', 'end');
			if (num[0] !== String(value)) notes.add('Numbers were normalized');
			i += num[0].length;
			continue;
		}
		// bare words: true / false / null / unquoted keys
		let word = /[A-Za-z_$][\w$-]*/y;
		word.lastIndex = i;
		let w = word.exec(src);
		if (w) {
			let text = w[0];
			i += text.length;
			let rest = src.substring(i).match(/^\s*(:?)/);
			if (rest[1] === ':') {
				beforeValue();
				push('"' + text + '"', 'end');
				notes.add('Unquoted keys were quoted');
			} else if (['true', 'false', 'null'].includes(text)) {
				beforeValue();
				push(text, 'end');
			} else if (text === 'undefined' || text === 'NaN' || text === 'Infinity') {
				beforeValue();
				push('null', 'end');
				notes.add(`"${text}" was replaced by null`);
			} else {
				beforeValue();
				push('"' + text + '"', 'end');
				notes.add('Unquoted words were turned into strings');
			}
			continue;
		}
		// unknown character: keep it so the error position is reported
		push(c);
		i++;
	}
	return {text: parts.join(''), notes: [...notes]};
}

function describeJSONError(err, text) {
	let message = String(err && err.message || err);
	let pos = -1;
	let m = /position (\d+)/.exec(message);
	if (m) pos = Number(m[1]);
	let lc = /line (\d+) column (\d+)/.exec(message);
	let place = '';
	if (pos >= 0) {
		let before = text.slice(0, pos);
		let line = before.split('\n').length;
		let col = pos - before.lastIndexOf('\n');
		let snippet = text.slice(Math.max(0, pos - 25), pos + 25).replace(/\s+/g, ' ');
		place = ` Problem near line ${line}, column ${col}: ...${snippet}...`;
	} else if (lc) {
		place = ` Problem near line ${lc[1]}, column ${lc[2]}.`;
	}
	return 'The JSON is not valid.' + place + ` (${message})`;
}

export function parseSpecText(text) {
	if (!String(text || '').trim()) throw new SpecError('The box is empty. Paste the JSON first.');
	let {json, notes} = extractJSONText(text);
	try {
		return {spec: JSON.parse(json), notes};
	} catch (err) {}
	let repaired = repairJSON(json);
	try {
		let spec = JSON.parse(repaired.text);
		repaired.notes.forEach(note => notes.push(note));
		return {spec, notes};
	} catch (err) {
		throw new SpecError(describeJSONError(err, repaired.text));
	}
}

function isNativeProject(spec) {
	return !!(spec && !Array.isArray(spec) && spec.meta && spec.meta.format_version);
}

export function loadAISpec(text) {
	let {spec, notes} = parseSpecText(text);
	// Already a native .bbmodel? Load directly.
	if (isNativeProject(spec)) {
		Codecs.project.load(spec, {path: (spec.name || 'ai_model') + '.bbmodel', no_file: true});
		return {warnings: [], notes, stats: null};
	}
	let result = buildModelFromSpec(spec);
	Codecs.project.load(result.model, {path: result.model.name + '.bbmodel', no_file: true});
	return {warnings: result.warnings, notes: notes.concat(result.notes), stats: result.stats};
}

// Validates a pasted spec without building anything. Used by the live check in the dialog.
export function analyzeAISpec(text) {
	try {
		let {spec, notes} = parseSpecText(text);
		if (isNativeProject(spec)) {
			return {ok: true, errors: [], warnings: [], notes: notes.concat('This is a native .bbmodel and will be loaded as is'), stats: null};
		}
		let result = buildModelFromSpec(spec, null, {dry: true});
		return {ok: true, errors: [], warnings: result.warnings, notes: notes.concat(result.notes), stats: result.stats};
	} catch (err) {
		return {ok: false, errors: [String(err && err.message || err)], warnings: [], notes: [], stats: null};
	}
}

// Text the user can paste back to the AI so it fixes its own mistakes
export function buildIssueReport(analysis) {
	let issues = analysis.errors.concat(analysis.warnings);
	if (!issues.length) return '';
	return 'The Blockbench AI Builder found problems in the JSON you gave me. Fix ALL of them and reply with the complete corrected JSON only (one code block, strictly valid JSON, no comments):\n\n'
		+ issues.map(issue => '- ' + issue).join('\n');
}

export const AI_PROMPT = [
	'You are a Blockbench model generator. Reply with ONE JSON object in a single code block and nothing else.',
	'The JSON must be strictly valid: double quotes, no comments, no trailing commas, no "..." placeholders.',
	'',
	'SPEC',
	'{ "name": "robot", "texture_size": [64, 64],',
	'  "bones": [ { "name": "body", "pivot": [0, 12, 0], "rotation": [0, 0, 0],',
	'      "cubes": [ { "name": "torso", "from": [-4, 12, -2], "to": [4, 24, 2], "paint": "#3366cc" } ],',
	'      "children": [ { "name": "head", "pivot": [0, 24, 0], "cubes": [ { "name": "head_cube", "from": [-4, 24, -4], "to": [4, 32, 4], "paint": "#ccaa88" } ] } ] } ],',
	'  "texture": { "ops": [ { "op": "rect", "cube": "head_cube", "face": "north", "x": 1, "y": 3, "w": 2, "h": 2, "color": "#000000" } ] },',
	'  "animations": [ { "name": "wave", "length": 1, "loop": true, "bones": { "head": { "rotation": [',
	'      { "time": 0, "value": [0, 0, 0] }, { "time": 0.5, "value": [0, 20, 0], "interp": "catmullrom" }, { "time": 1, "value": [0, 0, 0] } ] } } } ] }',
	'',
	'RULES',
	'1. 1 unit = 1 texture pixel. Y is up. The model front faces north (-Z).',
	'2. Every cube needs "from" and "to" as [x, y, z] with from smaller than to on every axis. Use INTEGER sizes (to - from) so the texture maps exactly.',
	'3. Cubes go inside bones. Bones nest with "children" and have a "pivot" (rotation origin). Optional cube fields: name, paint, rotation, pivot, inflate, mirror, uv.',
	'4. Cube names and bone names must be unique (case sensitive). Texture ops and animations refer to them by name.',
	'5. "paint" is "#rrggbb" (auto-shaded per face) or { "default": "#rrggbb", "north": "#rrggbb", "up": "#rrggbb" }. Faces: north, south, east, west, up, down.',
	'6. Face sizes of a cube W (x) by H (y) by D (z): north and south are W x H pixels, east and west are D x H, up and down are W x D.',
	'7. Texture ops run in order after the auto paint: fill {color}; rect {x,y,w,h,color}; pixel {x,y,color}; pixels {x,y,rows:["ab.","ba."],palette:{"a":"#f00","b":"#0f0"}} ("." = skip); noise {amount,seed}.',
	'   Add "cube":"name" and "face":"north" (or "all") to an op to use coordinates relative to that cube face. Such ops are clipped to the face. Use this for eyes, mouths and details.',
	'8. Animation channels per bone: rotation (degrees), position (units), scale. Keyframes: { "time", "value": [x,y,z], "interp": "linear|catmullrom|step|bezier" }. loop: true, "once" or "hold".',
	'9. Make limbs separate bones with the pivot at the joint (shoulder, hip, neck) so they rotate correctly.',
	'',
	'BEFORE ANSWERING CHECK: valid JSON, every cube has from/to, names are unique, animation bones exist, sizes are integers, left/right parts are symmetric, feet are near y=0.',
	'If the model is very large, use fewer and larger cubes instead of letting the JSON get cut off.',
	'',
	'MY REQUEST:',
	'',
].join('\n');

async function readClipboardText() {
	try {
		if (typeof isApp !== 'undefined' && isApp && typeof clipboard !== 'undefined' && clipboard.readText) {
			return clipboard.readText();
		}
		if (navigator.clipboard && navigator.clipboard.readText) {
			return await navigator.clipboard.readText();
		}
	} catch (err) {
		console.warn('AI Builder: clipboard read failed', err);
	}
	return null;
}

let last_spec_text = '';

function openAIBuilderDialog() {
	const small_screen = window.innerWidth < 720;
	const textarea_height = Math.round(Math.max(130, Math.min(340, window.innerHeight * (small_screen ? 0.3 : 0.42))));
	let dialog;
	let check_timer = null;

	let status = document.createElement('div');
	status.className = 'ai_builder_status';

	function addLine(text, class_name) {
		let line = document.createElement('div');
		line.className = 'ai_builder_status_line ' + class_name;
		line.textContent = text;
		status.append(line);
	}
	function renderStatus(analysis) {
		status.innerHTML = '';
		if (!analysis) {
			addLine('Paste the JSON or upload a .json file, then tap Build. Use "Copy AI Prompt" to teach your AI the format.', 'subtle');
			return;
		}
		if (!analysis.ok) {
			analysis.errors.forEach(err => addLine('\u2716 ' + err, 'error'));
			return;
		}
		let st = analysis.stats;
		if (st) {
			let parts = [`${st.cubes} cube${st.cubes == 1 ? '' : 's'}`, `${st.bones} bone${st.bones == 1 ? '' : 's'}`, `texture ${st.texture[0]}\u00d7${st.texture[1]}`];
			if (st.animations) parts.push(`${st.animations} animation${st.animations == 1 ? '' : 's'}`);
			addLine('\u2714 Ready: ' + parts.join(' \u00b7 '), 'ok');
		} else {
			addLine('\u2714 Ready', 'ok');
		}
		analysis.warnings.slice(0, 8).forEach(w => addLine('\u26a0 ' + w, 'warning'));
		if (analysis.warnings.length > 8) addLine(`...and ${analysis.warnings.length - 8} more`, 'warning');
		analysis.notes.forEach(note => addLine('\u2139 ' + note, 'subtle'));
	}
	function getText() {
		let result = dialog.getFormResult();
		return result ? String(result.spec || '') : '';
	}
	function refresh() {
		clearTimeout(check_timer);
		let text = getText();
		last_spec_text = text;
		renderStatus(text.trim() ? analyzeAISpec(text) : null);
	}
	function scheduleRefresh() {
		clearTimeout(check_timer);
		check_timer = setTimeout(refresh, 350);
	}
	async function pasteClipboard(and_build) {
		let text = await readClipboardText();
		if (text === null) {
			Blockbench.showQuickMessage('Clipboard access was blocked. Long-press the box and choose Paste.', 3500);
			let box = dialog.object.querySelector('textarea');
			if (box) box.focus();
			return;
		}
		if (!text.trim()) {
			Blockbench.showQuickMessage('The clipboard is empty', 2000);
			return;
		}
		dialog.setFormValues({spec: text}, false);
		refresh();
		if (and_build) dialog.confirm();
	}
	function uploadFile(and_build) {
		Blockbench.import({
			resource_id: 'ai_builder',
			extensions: ['json', 'bbmodel', 'txt'],
			type: 'JSON model spec',
			readtype: 'text',
		}, files => {
			let file = files && files[0];
			let text = file ? String(file.content || '') : '';
			if (!text.trim()) {
				Blockbench.showQuickMessage('The file is empty', 2000);
				return;
			}
			dialog.setFormValues({spec: text}, false);
			refresh();
			Blockbench.showQuickMessage('Loaded ' + (file.name || 'file') + ' (' + Math.round(text.length / 1024) + ' KB)', 2500);
			if (and_build) dialog.confirm();
		});
	}
	function copyIssues() {
		let text = getText();
		if (!text.trim()) {
			Blockbench.showQuickMessage('Nothing to check yet', 1500);
			return;
		}
		let report = buildIssueReport(analyzeAISpec(text));
		if (!report) {
			Blockbench.showQuickMessage('No problems found', 1500);
			return;
		}
		Clipbench.setText(report);
		Blockbench.showQuickMessage('Problems copied. Paste them to your AI so it can fix the JSON.', 3000);
	}

	function buildAs(format_id, export_pack) {
		let text = getText();
		let analysis = analyzeAISpec(text);
		if (!analysis.ok) {
			renderStatus(analysis);
			return;
		}
		try {
			let result = loadAISpec(text);
			let format = Formats[format_id];
			if (!format) throw new Error('Format not available: ' + format_id);
			format.convertTo();
			if (format_id == 'bedrock') {
				Project.geometry_name = String(Project.name || 'model').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
			}
			dialog.hide();
			if (export_pack && window.exportBedrockPack) {
				setTimeout(() => window.exportBedrockPack(), 300);
			} else if (format_id == 'optifine_entity') {
				Blockbench.showQuickMessage('Built as OptiFine entity model. Name the entity (e.g. chicken), then File > Export > Export OptiFine Full Model.', 5000);
			} else {
				Blockbench.showQuickMessage('Built as Bedrock entity. Use File > Export > Export Bedrock Entity Pack.' + (result.warnings.length ? ' (' + result.warnings.length + ' notes, tap Check)' : ''), 4500);
			}
		} catch (err) {
			console.error(err);
			renderStatus({ok: false, errors: [String(err && err.message || err)]});
		}
	}

	dialog = new Dialog({
		id: 'ai_builder',
		title: 'AI Builder',
		width: Math.min(720, window.innerWidth - 8),
		form_first: true,
		cancel_on_click_outside: false,
		lines: [status],
		form: {
			paste_tools: {
				type: 'buttons',
				buttons: ['Paste', 'Paste & Build', 'Clear'],
				click(index) {
					if (index == 0) return pasteClipboard(false);
					if (index == 1) return pasteClipboard(true);
					if (index == 2) {
						dialog.setFormValues({spec: ''}, false);
						refresh();
					}
				}
			},
			upload_tools: {
				type: 'buttons',
				buttons: ['Upload JSON File', 'Upload & Build'],
				click(index) {
					uploadFile(index == 1);
				}
			},
			spec: {
				type: 'textarea',
				label: 'JSON spec',
				full_width: true,
				height: textarea_height,
				value: last_spec_text,
				placeholder: '{ "name": "robot", "bones": [ ... ] }',
			},
			check_tools: {
				type: 'buttons',
				buttons: ['Check', 'Copy Problems for AI', 'Copy AI Prompt'],
				click(index) {
					if (index == 0) refresh();
					if (index == 1) copyIssues();
					if (index == 2) {
						Clipbench.setText(AI_PROMPT);
						Blockbench.showQuickMessage('AI prompt copied. Paste it into your AI chat, then describe the model.', 3500);
					}
				}
			},
			entity_tools: {
				type: 'buttons',
				buttons: ['Build Bedrock Entity', 'Build & Export Bedrock Pack', 'Build Java (OptiFine) Model'],
				click(index) {
					if (index == 0) buildAs('bedrock', false);
					if (index == 1) buildAs('bedrock', true);
					if (index == 2) buildAs('optifine_entity', false);
				}
			},
		},
		buttons: ['Build', 'dialog.cancel'],
		onFormChange() {
			last_spec_text = getText();
			scheduleRefresh();
		},
		onConfirm(form_result) {
			let text = String(form_result.spec || '');
			let analysis = analyzeAISpec(text);
			if (!analysis.ok) {
				renderStatus(analysis);
				return false;
			}
			try {
				let result = loadAISpec(text);
				let issues = result.warnings;
				if (issues.length) {
					Blockbench.showMessageBox({
						title: 'AI Builder',
						message: 'Model built, with notes:\n\n' + issues.slice(0, 15).map(w => '- ' + w).join('\n'),
						buttons: ['Copy Problems for AI', 'dialog.close'],
						cancelIndex: 1,
					}, button => {
						if (button == 0) {
							Clipbench.setText(buildIssueReport({errors: [], warnings: issues}));
							Blockbench.showQuickMessage('Problems copied', 1500);
						}
					});
				}
			} catch (err) {
				console.error(err);
				renderStatus({ok: false, errors: [String(err && err.message || err)]});
				return false;
			}
		},
	});
	dialog.show();
	refresh();
}

BARS.defineActions(function() {
	new Action('ai_builder', {
		icon: 'smart_toy',
		category: 'file',
		click() {
			openAIBuilderDialog();
		},
	});
});
