//AI Builder
// Paste a simple JSON spec (written by an AI) -> Blockbench builds the model,
// textures and animations. See AI_BUILDER.md for the spec format.

const FACE_SHADE = {up: 1.18, down: 0.68, north: 1, south: 0.86, east: 0.92, west: 0.8};
const FACES = ['north', 'east', 'south', 'west', 'up', 'down'];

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
function boxSize(cube) {
	let from = vec(cube.from), to = vec(cube.to);
	return [0, 1, 2].map(i => Math.max(0, Math.round(Math.abs(to[i] - from[i]))));
}
// Box-UV rectangles [x, y, w, h] for a cube of size [w,h,d] with offset [u,v]
function boxFaceRects(u, v, size) {
	let [w, h, d] = size;
	return {
		north: [u + d, v + d, w, h],
		east: [u, v + d, d, h],
		south: [u + 2 * d + w, v + d, w, h],
		west: [u + d + w, v + d, d, h],
		up: [u + d, v, w, d],
		down: [u + d + w, v, w, d],
	};
}
function seededRandom(seed) {
	let s = (seed >>> 0) || 1;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

/**
 * Convert an AI spec to a .bbmodel JSON object.
 * @param spec the parsed spec
 * @param createCanvas function (w, h) => canvas-like (default: DOM canvas)
 * @returns {{model: object, warnings: string[]}}
 */
export function buildModelFromSpec(spec, createCanvas) {
	createCanvas = createCanvas || ((w, h) => Object.assign(document.createElement('canvas'), {width: w, height: h}));
	const warnings = [];
	if (!spec || typeof spec !== 'object') throw new Error('Spec must be a JSON object');

	// 1. Collect cubes (depth-first) and build outliner
	const elements = [];
	const cube_infos = []; // {cube, element, size}
	const bone_by_name = {};
	const used_names = new Set();

	function uniqueName(name, fallback) {
		name = String(name || fallback);
		let result = name, i = 2;
		while (used_names.has(result)) result = name + '_' + i++;
		used_names.add(result);
		return result;
	}
	function makeCube(c, bone_pivot) {
		let from = vec(c.from), to = vec(c.to);
		let rotation = vec(c.rotation);
		let has_rot = rotation.some(v => v);
		let center = [0, 1, 2].map(i => (from[i] + to[i]) / 2);
		let element = {
			type: 'cube',
			name: uniqueName(c.name, 'cube'),
			uuid: newId(),
			from, to,
			origin: c.pivot ? vec(c.pivot) : (has_rot ? center : bone_pivot.slice()),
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
		cube_infos.push({cube: c, element, size: boxSize(c)});
		return element;
	}
	function makeNode(b, parent_pivot) {
		let pivot = b.pivot ? vec(b.pivot) : parent_pivot.slice();
		let group = {
			name: uniqueName(b.name, 'bone'),
			uuid: newId(),
			origin: pivot,
			rotation: vec(b.rotation),
			color: Number.isInteger(b.color) ? b.color : 0,
			export: true,
			isOpen: true,
			visibility: true,
			children: [],
		};
		if (bone_by_name[group.name]) warnings.push(`Duplicate bone name "${group.name}"`);
		bone_by_name[group.name] = group;
		if (Array.isArray(b.cubes)) {
			for (let c of b.cubes) group.children.push(makeCube(c, pivot).uuid);
		}
		if (Array.isArray(b.children)) {
			for (let child of b.children) group.children.push(makeNode(child, pivot));
		}
		return group;
	}
	const outliner = [];
	for (let c of (spec.cubes || [])) outliner.push(makeCube(c, [0, 0, 0]).uuid);
	for (let b of (spec.bones || [])) outliner.push(makeNode(b, [0, 0, 0]));
	if (!elements.length) throw new Error('Spec has no cubes. Add "bones" with "cubes", or a top-level "cubes" array.');

	// 2. Auto-pack box UVs (shelf packer)
	let size_in = Array.isArray(spec.texture_size) ? spec.texture_size : (spec.texture && spec.texture.size);
	let fixed_size = Array.isArray(size_in) && size_in[0] > 0 && size_in[1] > 0;
	let tw = fixed_size ? Math.round(size_in[0]) : 64;
	let th = fixed_size ? Math.round(size_in[1]) : 16;

	function pack(width) {
		let x = 0, y = 0, row_h = 0;
		for (let info of cube_infos) {
			let [w, h, d] = info.size;
			let bw = 2 * d + 2 * w, bh = d + h;
			if (Array.isArray(info.cube.uv) && info.cube.uv.length >= 2) {
				info.uv = [Number(info.cube.uv[0]) || 0, Number(info.cube.uv[1]) || 0];
				continue;
			}
			if (x + bw > width) {
				x = 0;
				y += row_h;
				row_h = 0;
			}
			info.uv = [x, y];
			x += bw;
			row_h = Math.max(row_h, bh);
		}
		return y + row_h;
	}
	if (!fixed_size) {
		let widest = Math.max(...cube_infos.map(i => 2 * i.size[2] + 2 * i.size[0]));
		tw = nextPow2(Math.max(64, widest));
		let used = pack(tw);
		// Grow width if too tall relative to width, keeps texture roughly square
		while (used > tw && tw < 1024) {
			tw *= 2;
			used = pack(tw);
		}
		th = nextPow2(used);
	} else {
		let used = pack(tw);
		if (used > th) warnings.push(`Texture ${tw}x${th} is too small for all cubes (needs height ${used}). Some cubes overflow. Increase texture_size.`);
	}

	for (let info of cube_infos) {
		let rects = boxFaceRects(info.uv[0], info.uv[1], info.size);
		info.rects = rects;
		info.element.uv_offset = info.uv.slice();
		for (let face of FACES) {
			let [x, y, w, h] = rects[face];
			let uv = [x, y, x + w, y + h];
			if (info.element.mirror_uv) uv = [x + w, y, x, y + h];
			info.element.faces[face] = {uv, texture: 0};
		}
	}

	// 3. Paint texture
	const canvas = createCanvas(tw, th);
	const ctx = canvas.getContext('2d');
	ctx.imageSmoothingEnabled = false;
	function px(x, y, w, h, color) {
		ctx.fillStyle = color;
		ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
	}
	// base paint for every cube
	for (let info of cube_infos) {
		let paint = info.cube.paint;
		if (paint === undefined || paint === null) paint = '#9a9a9a';
		let base = typeof paint === 'string' ? paint : (paint.default || '#9a9a9a');
		for (let face of FACES) {
			let color = (paint && typeof paint === 'object' && paint[face]) ? paint[face] : shadeColor(base, FACE_SHADE[face]);
			let [x, y, w, h] = info.rects[face];
			if (w > 0 && h > 0) px(x, y, w, h, parseColor(color));
		}
	}
	const cube_by_name = {};
	for (let info of cube_infos) if (!cube_by_name[info.element.name]) cube_by_name[info.element.name] = info;

	function runOp(op, offset_x = 0, offset_y = 0) {
		let ox = offset_x, oy = offset_y;
		switch (op.op) {
			case 'fill':
				px(0, 0, tw, th, parseColor(op.color));
				break;
			case 'rect':
				px(ox + op.x, oy + op.y, op.w, op.h, parseColor(op.color));
				break;
			case 'pixel':
				px(ox + op.x, oy + op.y, 1, 1, parseColor(op.color));
				break;
			case 'pixels': {
				let palette = op.palette || {};
				(op.rows || []).forEach((row, ry) => {
					for (let rx = 0; rx < row.length; rx++) {
						let key = row[rx];
						if (key === '.' || key === ' ') continue;
						if (!palette[key]) {
							warnings.push(`pixels: palette has no "${key}"`);
							continue;
						}
						px(ox + (op.x || 0) + rx, oy + (op.y || 0) + ry, 1, 1, parseColor(palette[key]));
					}
				});
				break;
			}
			case 'noise': {
				let rand = seededRandom(op.seed ?? 1);
				let amount = Number(op.amount ?? 0.1);
				let x0 = ox + (op.x || 0), y0 = oy + (op.y || 0);
				let w = op.w ?? tw, h = op.h ?? th;
				for (let y = 0; y < h; y++) {
					for (let x = 0; x < w; x++) {
						let f = 1 + (rand() * 2 - 1) * amount;
						// Overlay translucent black/white so existing colors get varied
						ctx.fillStyle = f >= 1 ? `rgba(255,255,255,${(f - 1).toFixed(3)})` : `rgba(0,0,0,${(1 - f).toFixed(3)})`;
						ctx.fillRect(x0 + x, y0 + y, 1, 1);
					}
				}
				break;
			}
			default:
				warnings.push(`Unknown texture op "${op.op}"`);
		}
	}
	let ops = (spec.texture && spec.texture.ops) || spec.texture_ops || [];
	for (let op of ops) {
		if (!op || typeof op !== 'object') continue;
		if (op.cube) {
			let info = cube_by_name[op.cube];
			if (!info) {
				warnings.push(`Texture op references unknown cube "${op.cube}"`);
				continue;
			}
			let rect = info.rects[op.face || 'north'];
			if (!rect) {
				warnings.push(`Unknown face "${op.face}" (use north/south/east/west/up/down)`);
				continue;
			}
			runOp(op, rect[0], rect[1]);
		} else {
			runOp(op);
		}
	}
	let source = canvas.toDataURL('image/png');

	// 4. Animations
	const animations = [];
	for (let anim of (spec.animations || [])) {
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
		for (let bone_name in (anim.bones || {})) {
			let group = bone_by_name[bone_name];
			if (!group) {
				warnings.push(`Animation "${animation.name}": unknown bone "${bone_name}"`);
				continue;
			}
			let keyframes = [];
			let channels = anim.bones[bone_name];
			for (let channel of ['rotation', 'position', 'scale']) {
				for (let kf of (channels[channel] || [])) {
					let value = kf.value;
					if (typeof value === 'number') value = [value, value, value];
					let v = Array.isArray(value) ? value : (channel == 'scale' ? [1, 1, 1] : [0, 0, 0]);
					keyframes.push({
						uuid: newId(),
						channel,
						time: Number(kf.time) || 0,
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
	return {model, warnings};
}

function extractJSON(text) {
	text = String(text || '').trim();
	text = text.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '');
	let start = text.indexOf('{'), end = text.lastIndexOf('}');
	if (start == -1 || end == -1) throw new Error('No JSON object found in pasted text');
	return JSON.parse(text.substring(start, end + 1));
}

export function loadAISpec(text) {
	let spec = extractJSON(text);
	// Already a native .bbmodel? Load directly.
	if (spec.meta && spec.meta.format_version) {
		Codecs.project.load(spec, {path: (spec.name || 'ai_model') + '.bbmodel', no_file: true});
		return [];
	}
	let {model, warnings} = buildModelFromSpec(spec);
	Codecs.project.load(model, {path: model.name + '.bbmodel', no_file: true});
	return warnings;
}

BARS.defineActions(function() {
	new Action('ai_builder', {
		icon: 'smart_toy',
		category: 'file',
		click() {
			new Dialog({
				id: 'ai_builder',
				title: 'AI Builder',
				width: 720,
				form: {
					spec: {
						type: 'textarea',
						label: 'Paste JSON spec',
						height: 320,
						placeholder: '{ "name": "robot", "bones": [ ... ] }',
					},
				},
				buttons: ['Build', 'dialog.cancel'],
				onConfirm(form_result) {
					try {
						let warnings = loadAISpec(form_result.spec);
						if (warnings.length) {
							Blockbench.showMessageBox({
								title: 'AI Builder',
								message: 'Model built, with notes:\n\n' + warnings.slice(0, 15).join('\n'),
							});
						}
					} catch (err) {
						console.error(err);
						Blockbench.showMessageBox({
							title: 'AI Builder error',
							message: String(err && err.message || err),
						});
						return false;
					}
				},
			}).show();
		},
	});
});
