// Export Bedrock Entity Pack
// One tap export: geometry + texture + animations + client entity + render controller
// + behavior entity + manifests, zipped as RP/ and BP/ folders.

function newUUID() {
	if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
		let r = Math.random() * 16 | 0;
		return (c == 'x' ? r : (r & 3 | 8)).toString(16);
	});
}
const J = obj => JSON.stringify(obj, null, 2);

function exportBedrockPack() {
	if (!Project || Format.id !== 'bedrock') {
		Blockbench.showQuickMessage('Convert the project to Bedrock Entity first', 2500);
		return;
	}
	if (!Project.geometry_name || Project.geometry_name == 'unknown' || /[^\w.]/.test(Project.geometry_name)) {
		// identifiers may only contain letters, digits, _ and .
		Project.geometry_name = String(Project.geometry_name && Project.geometry_name != 'unknown' ? Project.geometry_name : (Project.name || 'model'))
			.replace(/^geometry\./, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
	}
	const geo_name = Project.geometry_name;
	const id = String(geo_name).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
	const entity_id = 'custom:' + id;
	const warnings = [];

	const archive = new JSZip();
	const RP = archive.folder('RP'), BP = archive.folder('BP');

	// geometry
	let geo = Formats.bedrock.codec.compile();
	if (typeof geo !== 'string') geo = J(geo);
	RP.file(`models/entity/${id}.geo.json`, geo);

	// animations (keys become animation.<id>.<name> if not already namespaced)
	const anim_map = {};
	let anims = Animation.all.slice();
	if (anims.length) {
		const codec = AnimationCodec.getCodec() || AnimationCodec.codecs.bedrock;
		const file = codec.compileFile(anims);
		const renamed = {};
		for (let key in file.animations) {
			let full = key.startsWith('animation.') ? key : `animation.${id}.${key}`;
			renamed[full] = file.animations[key];
			anim_map[full.split('.').pop()] = full;
		}
		file.animations = renamed;
		RP.file(`animations/${id}.animation.json`, J(file));
	} else {
		warnings.push('No animations in project.');
	}

	// texture
	const tex = Texture.all[0];
	if (tex) {
		RP.file(`textures/entity/${id}.png`, tex.getBase64(), {base64: true});
	} else {
		warnings.push('No texture in project.');
	}
	if (Texture.all.length > 1) warnings.push('Only the first texture was exported.');

	// client entity
	const animate = [];
	if (anim_map.idle) animate.push('idle');
	if (anim_map.walk) animate.push({walk: 'query.modified_move_speed'});
	if (!animate.length && Object.keys(anim_map).length) animate.push(Object.keys(anim_map)[0]);
	const desc = {
		identifier: entity_id,
		materials: {default: 'entity_alphatest'},
		textures: {default: `textures/entity/${id}`},
		geometry: {default: 'geometry.' + geo_name},
		render_controllers: [`controller.render.${id}`],
		spawn_egg: {base_color: '#8a8a8a', overlay_color: '#444444'}
	};
	if (Object.keys(anim_map).length) {
		desc.animations = anim_map;
		desc.scripts = {animate};
	}
	RP.file(`entity/${id}.entity.json`, J({format_version: '1.10.0', 'minecraft:client_entity': {description: desc}}));
	RP.file(`render_controllers/${id}.render_controllers.json`, J({
		format_version: '1.8.0',
		render_controllers: {
			[`controller.render.${id}`]: {
				geometry: 'Geometry.default',
				materials: [{'*': 'Material.default'}],
				textures: ['Texture.default']
			}
		}
	}));

	// behavior entity
	BP.file(`entities/${id}.json`, J({
		format_version: '1.16.0',
		'minecraft:entity': {
			description: {identifier: entity_id, is_spawnable: true, is_summonable: true, is_experimental: false},
			components: {
				'minecraft:type_family': {family: [id, 'mob']},
				'minecraft:health': {value: 8, max: 8},
				'minecraft:collision_box': {width: 0.6, height: 1},
				'minecraft:physics': {},
				'minecraft:movement': {value: 0.2},
				'minecraft:movement.basic': {},
				'minecraft:navigation.walk': {can_path_over_water: true, avoid_water: true},
				'minecraft:jump.static': {},
				'minecraft:behavior.random_stroll': {priority: 6, speed_multiplier: 1},
				'minecraft:behavior.look_at_player': {priority: 7, look_distance: 6},
				'minecraft:behavior.random_look_around': {priority: 9}
			}
		}
	}));

	// manifests
	const rp_uuid = newUUID();
	RP.file('manifest.json', J({
		format_version: 2,
		header: {name: `${id} RP`, description: 'Generated with Blockbench', uuid: rp_uuid, version: [1, 0, 0], min_engine_version: [1, 20, 0]},
		modules: [{type: 'resources', uuid: newUUID(), version: [1, 0, 0]}]
	}));
	BP.file('manifest.json', J({
		format_version: 2,
		header: {name: `${id} BP`, description: 'Generated with Blockbench', uuid: newUUID(), version: [1, 0, 0], min_engine_version: [1, 20, 0]},
		modules: [{type: 'data', uuid: newUUID(), version: [1, 0, 0]}],
		dependencies: [{uuid: rp_uuid, version: [1, 0, 0]}]
	}));

	archive.file('README.txt', [
		`Entity: ${entity_id}`,
		'Install: zip the RP folder and the BP folder separately, rename them to .mcpack and open both.',
		'Enable both packs on a world, then run:  /summon ' + entity_id,
		anim_map.idle || anim_map.walk ? 'idle plays always, walk is blended by movement speed.' : 'Wire animations in RP/entity yourself.',
		...warnings
	].join('\n'));

	archive.generateAsync({type: 'blob'}).then(content => {
		Blockbench.export({
			type: 'Zip Archive',
			extensions: ['zip'],
			name: id + '_addon',
			content: content,
			savetype: 'zip'
		}, () => {
			Blockbench.showQuickMessage(warnings.length ? warnings.join(' ') : 'Bedrock entity pack exported', 3000);
		});
	});
}

BARS.defineActions(function() {
	new Action('export_bedrock_pack', {
		name: 'Export Bedrock Entity Pack',
		description: 'Export geometry, texture, animations and entity files as a zip',
		icon: 'archive',
		category: 'file',
		condition: () => Format && Format.id === 'bedrock',
		click() {
			exportBedrockPack();
		}
	});
});

window.exportBedrockPack = exportBedrockPack;
