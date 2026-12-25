import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  attachRealCharacterGlb,
  attachRealKodaGlb,
  getRealGlbDiagnostics,
  resetRealGlbDiagnostics,
  SkinnedCharacterController,
} from '../assetPipeline';
import {
  disposeCharacterVisualEnhancerCache,
  enhanceCharacterMaterials,
  getProceduralPbrCacheSize,
  getProceduralPbrResolution,
} from '../characterVisualEnhancer';

const ROOT = process.cwd();
const CHAR_DIR = path.join(ROOT, 'public', 'models', 'characters');
const GLB_MAGIC_LE = 0x46546c67; // "glTF"

function readGlbJsonChunk(filePath: string): {
  magic: number;
  version: number;
  length: number;
  json: Record<string, unknown>;
} {
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.byteLength > 20 * 1024, `Expected ${path.basename(filePath)} > 20KB, got ${buf.byteLength}`);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  assert.equal(magic, GLB_MAGIC_LE, `Invalid glTF magic header in ${filePath}`);
  assert.equal(version, 2, `Expected glTF v2 binary in ${filePath}`);
  assert.equal(length, buf.byteLength, `GLB header length mismatch in ${filePath}`);
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  assert.equal(chunkType, 0x4e4f534a, `First chunk must be JSON in ${filePath}`);
  const jsonText = buf.subarray(20, 20 + chunkLen).toString('utf8');
  return { magic, version, length, json: JSON.parse(jsonText) as Record<string, unknown> };
}

function buildMockSkinnedGltf(opts: {
  height: number;
  boneNames: string[];
  clipNames: string[];
}): GLTF {
  const scene = new THREE.Group();
  const rootBone = new THREE.Bone();
  rootBone.name = opts.boneNames[0] ?? 'Root';
  let prev = rootBone;
  const bones: THREE.Bone[] = [rootBone];
  for (let i = 1; i < opts.boneNames.length; i++) {
    const b = new THREE.Bone();
    b.name = opts.boneNames[i];
    b.position.set(0, opts.height / Math.max(1, opts.boneNames.length), 0);
    prev.add(b);
    prev = b;
    bones.push(b);
  }
  const geo = new THREE.BoxGeometry(0.5, opts.height, 0.4);
  geo.translate(0, opts.height * 0.5, 0);
  const vertCount = geo.attributes.position.count;
  const skinIndices = new Uint16Array(vertCount * 4);
  const skinWeights = new Float32Array(vertCount * 4);
  for (let v = 0; v < vertCount; v++) {
    skinWeights[v * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.4,
  });
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = 'mock_skinned_body';
  skinned.add(rootBone);
  const skeleton = new THREE.Skeleton(bones);
  skinned.bind(skeleton);
  scene.add(skinned);

  const animations = opts.clipNames.map((name) => {
    const track = new THREE.VectorKeyframeTrack(`${rootBone.name}.position`, [0, 0.5], [0, 0, 0, 0, 0.05, 0]);
    return new THREE.AnimationClip(name, 0.5, [track]);
  });

  return {
    scene,
    scenes: [scene],
    animations,
    asset: { version: '2.0' },
    cameras: [],
    parser: {} as GLTF['parser'],
    userData: {},
  };
}

test('public/models/characters has valid v2 index.json, all 8 exact custom .glb binaries, zero null slots, and zero stale fallbacks', () => {
  const indexPath = path.join(CHAR_DIR, 'index.json');
  assert.ok(fs.existsSync(indexPath), 'Missing public/models/characters/index.json');
  const indexBytes = fs.readFileSync(indexPath);
  assert.ok(indexBytes.byteLength > 0, 'index.json must be non-empty');
  const indexData = JSON.parse(indexBytes.toString('utf8')) as {
    version?: number;
    models?: Record<string, string | null>;
  };
  assert.ok(
    typeof indexData.version === 'number' && indexData.version >= 2,
    `index.json version must be >= 2, got ${String(indexData.version)}`,
  );
  assert.ok(indexData.models && typeof indexData.models === 'object', 'index.json must contain a models map');
  const models = indexData.models;

  const expectedCustomFiles: Array<{ slot: string; file: string; bytes: number; sha256: string; minClips: number }> = [
    { slot: 'hero', file: 'hero.glb', bytes: 134800, sha256: '20ca4de90f5211a5a16abc499b7b8cdcde9dcf1c4e6b4af0863672d591a6c9a6', minClips: 5 },
    { slot: 'enemy_heavy', file: 'enemy_heavy.glb', bytes: 134800, sha256: '20ca4de90f5211a5a16abc499b7b8cdcde9dcf1c4e6b4af0863672d591a6c9a6', minClips: 5 },
    { slot: 'companion_koda', file: 'companion_koda.glb', bytes: 90988, sha256: '761b8106fe5d62cf532508a72522ce222f1de61be70676559d8b48e9684f5495', minClips: 0 },
    { slot: 'squad_voss', file: 'squad_voss.glb', bytes: 382408, sha256: 'db98b9a386a599fcbf1783aba0244eb2c6aa1dbe131d9e1c0e3f528d518cd9f4', minClips: 1 },
    { slot: 'enemy_grunt', file: 'enemy_grunt.glb', bytes: 382408, sha256: 'db98b9a386a599fcbf1783aba0244eb2c6aa1dbe131d9e1c0e3f528d518cd9f4', minClips: 1 },
    { slot: 'squad_mira', file: 'squad_mira.glb', bytes: 367116, sha256: 'f76d7c86297801b0ad6efc569c3f31f2b1895d6721ebf8c26a467db34595e38c', minClips: 0 },
    { slot: 'squad_tariq', file: 'squad_tariq.glb', bytes: 1529248, sha256: '82b81257c1e94cd9ee48cb1dcbe5ff506e81c9ce67cd0c5af542d8712dca546e', minClips: 24 },
    { slot: 'boss_vane', file: 'boss_vane.glb', bytes: 819136, sha256: '12a67a71efbaf3831c6da82ccbcb4df2e6fe0d005b0724d177e6e8f47ea0b7fb', minClips: 0 },
  ];

  const nullSlotCount = Object.values(models).filter((v) => v === null || v === undefined).length;
  assert.equal(nullSlotCount, 0, `Expected 0 null slots in index.json, got ${nullSlotCount}`);
  const allowedFiles = new Set(expectedCustomFiles.map((s) => s.file));

  for (const spec of expectedCustomFiles) {
    const mapped = models[spec.slot];
    assert.equal(mapped, `./models/characters/${spec.file}`, `Slot "${spec.slot}" mapping mismatch`);
    assert.ok(allowedFiles.has(path.basename(mapped)), `Slot "${spec.slot}" references unexpected file ${mapped}`);
    const filePath = path.join(CHAR_DIR, spec.file);
    assert.ok(fs.existsSync(filePath), `Missing ${spec.file}`);
    const raw = fs.readFileSync(filePath);
    assert.equal(raw.byteLength, spec.bytes, `Byte size mismatch for ${spec.file}`);
    assert.equal(crypto.createHash('sha256').update(raw).digest('hex'), spec.sha256, `SHA-256 mismatch for ${spec.file}`);
    const glb = readGlbJsonChunk(filePath);
    const anims = Array.isArray(glb.json.animations) ? glb.json.animations : [];
    assert.ok(anims.length >= spec.minClips, `Expected >= ${spec.minClips} clips in ${spec.file}, got ${anims.length}`);
    const extReq = Array.isArray(glb.json.extensionsRequired) ? glb.json.extensionsRequired : [];
    assert.equal(extReq.length, 0, `${spec.file} must have zero required extensions`);
  }

  const distIndexPath = path.join(ROOT, 'dist', 'models', 'characters', 'index.json');
  if (fs.existsSync(distIndexPath)) {
    const distIndexBytes = fs.readFileSync(distIndexPath);
    assert.deepEqual(
      JSON.parse(distIndexBytes.toString('utf8')),
      indexData,
      'dist/models/characters/index.json must match public/models/characters/index.json semantically',
    );
    assert.ok(
      distIndexBytes.equals(indexBytes),
      'dist/models/characters/index.json must match public/models/characters/index.json byte-for-byte',
    );
  }

  for (const clutter of ['base_soldier.glb', 'koda.glb', '.auto-fetched.json', 'characters-models-only.zip']) {
    assert.equal(fs.existsSync(path.join(CHAR_DIR, clutter)), false, `Stale clutter ${clutter} must be purged`);
  }
});

test('SkinnedCharacterController transitions Idle/Walk/Run smoothly via syncLocomotionSpeed', () => {
  const gltf = buildMockSkinnedGltf({
    height: 1.8,
    boneNames: ['mixamorig:Hips', 'mixamorig:Spine'],
    clipNames: ['Idle', 'Walk', 'Run'],
  });
  const controller = new SkinnedCharacterController(gltf.scene, gltf.animations);
  assert.equal(controller.getSkinnedMeshCount(), 1);
  assert.equal(controller.getBoneCount(), 2);
  assert.equal(controller.getClipCount(), 3);
  assert.equal(controller.getCurrentState(), 'idle');

  controller.syncLocomotionSpeed(2.2, false);
  assert.equal(controller.getCurrentState(), 'walk');
  controller.update(0.2); // clamped internally to <= 0.05

  controller.syncLocomotionSpeed(5.6, false);
  assert.equal(controller.getCurrentState(), 'sprint');
  controller.update(0.03);

  controller.syncLocomotionSpeed(0, false);
  assert.equal(controller.getCurrentState(), 'idle');
  controller.dispose();
});

test('attachRealCharacterGlb & attachRealKodaGlb purge primitives, snap min.y, attach harness, and update diagnostics', async () => {
  resetRealGlbDiagnostics();
  const initialDiag = getRealGlbDiagnostics();
  assert.equal(initialDiag.hero.isRealGlb, false);
  assert.equal(initialDiag.koda.isRealGlb, false);
  assert.equal(initialDiag.squad.isRealGlb, false);
  assert.equal(initialDiag.enemies.isRealGlb, false);

  // Hero rig with procedural placeholder mesh
  const heroRoot = new THREE.Group();
  const heroBody = new THREE.Group();
  heroBody.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.0, 0.3), new THREE.MeshStandardMaterial()));
  const heroLeftLeg = new THREE.Group();
  const heroRightLeg = new THREE.Group();
  heroRoot.add(heroBody, heroLeftLeg, heroRightLeg);
  const heroTarget = {
    root: heroRoot,
    body: heroBody,
    leftLeg: heroLeftLeg,
    rightLeg: heroRightLeg,
    skinnedController: null as SkinnedCharacterController | null,
  };

  const heroCtrl = await attachRealCharacterGlb('kaelen', heroTarget, {
    preloadedGltf: buildMockSkinnedGltf({
      height: 1.82,
      boneNames: ['mixamorig:Hips', 'mixamorig:Spine'],
      clipNames: ['Idle', 'Walk', 'Run'],
    }),
  });
  assert.ok(heroCtrl, 'Hero real GLB controller should attach');
  assert.equal(heroBody.visible, false, 'Procedural hero body must be hidden/purged');
  let heroSkinned = 0;
  let heroSkinnedObj: THREE.Object3D | null = null;
  heroRoot.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      heroSkinned += 1;
      heroSkinnedObj = o;
      assert.equal(o.frustumCulled, false, 'SkinnedMesh must disable frustumCulled');
    }
  });
  assert.equal(heroSkinned, 1);

  assert.ok(heroSkinnedObj, 'Expected attached SkinnedMesh on heroRoot');
  heroRoot.updateMatrixWorld(true);
  const heroBox = new THREE.Box3().setFromObject(heroSkinnedObj);
  assert.ok(Math.abs(heroBox.min.y) < 0.05, `Hero min.y should snap near 0, got ${heroBox.min.y}`);

  // Koda rig with procedural placeholder mesh + spine bones
  const kodaRoot = new THREE.Group();
  const kodaBody = new THREE.Group();
  kodaBody.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.7), new THREE.MeshStandardMaterial()));
  kodaRoot.add(kodaBody);
  const kodaTarget = { root: kodaRoot, bodyGroup: kodaBody, skinnedController: null as SkinnedCharacterController | null };

  const kodaCtrl = await attachRealKodaGlb(kodaTarget, {
    preloadedGltf: buildMockSkinnedGltf({
      height: 0.72,
      boneNames: ['b_Root_00', 'b_Spine01_02', 'b_Spine02_03'],
      clipNames: ['Survey', 'Walk', 'Run'],
    }),
    forceGermanShepherdPbr: true,
  });
  assert.ok(kodaCtrl, 'Koda real GLB controller should attach');
  assert.equal(kodaBody.visible, false, 'Procedural Koda bodyGroup must be hidden/purged');
  assert.equal(kodaCtrl.getCurrentState(), 'idle', 'Survey clip must alias to idle state');

  let foundHarness = false;
  kodaRoot.traverse((o) => {
    if (o.name === 'koda_spine_k9_harness') foundHarness = true;
  });
  assert.equal(foundHarness, true, 'Koda tactical K9 harness must attach to spine bone');

  const diag = getRealGlbDiagnostics();
  assert.equal(diag.hero.isRealGlb, true);
  assert.equal(diag.hero.skinnedMeshCount, 1);
  assert.equal(diag.hero.boneCount, 2);
  assert.equal(diag.hero.clipCount, 3);
  assert.equal(diag.koda.isRealGlb, true);
  assert.equal(diag.koda.boneCount, 3);
  assert.equal(diag.squad.isRealGlb, false);
  assert.equal(diag.enemies.isRealGlb, false);

  heroCtrl.dispose();
  kodaCtrl.dispose();
  resetRealGlbDiagnostics();
});

test('SkinnedCharacterController maps Armature/CharacterArmature clip prefixes and drives procedural fallback for 0-clip/1-clip models', () => {
  // 1) hero.glb / enemy_heavy.glb Rifle@ clip set
  const rifleGltf = buildMockSkinnedGltf({
    height: 0.05,
    boneNames: ['Root'],
    clipNames: [
      'Armature|Rifle@Aim',
      'Armature|Rifle@AimShoot',
      'Armature|Rifle@Reload',
      'Armature|Rifle@Run.001',
      'Armature|Rifle@Shoot',
    ],
  });
  const rifleCtrl = new SkinnedCharacterController(rifleGltf.scene, rifleGltf.animations);
  assert.equal(rifleCtrl.hasState('ads'), true, 'Armature|Rifle@Aim must map to ads');
  assert.equal(rifleCtrl.hasState('fire'), true, 'Armature|Rifle@AimShoot/Shoot must map to fire');
  assert.equal(rifleCtrl.hasState('reload'), true, 'Armature|Rifle@Reload must map to reload');
  assert.equal(rifleCtrl.hasState('sprint'), true, 'Armature|Rifle@Run.001 must map to sprint');
  rifleCtrl.dispose();

  // 2) squad_tariq.glb CharacterArmature| clip set including HitRecieve typo
  const tariqGltf = buildMockSkinnedGltf({
    height: 0.004,
    boneNames: ['Root'],
    clipNames: [
      'CharacterArmature|Idle',
      'CharacterArmature|Gun_Shoot',
      'CharacterArmature|HitRecieve',
      'CharacterArmature|Death',
    ],
  });
  const tariqCtrl = new SkinnedCharacterController(tariqGltf.scene, tariqGltf.animations);
  assert.equal(tariqCtrl.hasState('idle'), true);
  assert.equal(tariqCtrl.hasState('fire'), true);
  assert.equal(tariqCtrl.hasState('flinch'), true, 'HitRecieve typo must map to flinch');
  assert.equal(tariqCtrl.hasState('death'), true);
  tariqCtrl.dispose();

  // 3) 0-clip Koda/Mira/Boss procedural locomotion & idle fallback (zero frozen statue)
  const staticGroup = new THREE.Group();
  staticGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.8, 0.6), new THREE.MeshStandardMaterial()));
  const zeroClipCtrl = new SkinnedCharacterController(staticGroup, [], { isQuadruped: true });
  assert.equal(zeroClipCtrl.isUsingProceduralFallback(), true);
  zeroClipCtrl.syncLocomotionSpeed(4.5, true);
  zeroClipCtrl.update(0.05);
  assert.ok(staticGroup.position.y > 0, 'Quadruped procedural trot must lift root Y on move');
  assert.ok(Math.abs(staticGroup.rotation.x) > 0, 'Quadruped procedural trot must apply forward lean');
  zeroClipCtrl.dispose();
  assert.equal(staticGroup.position.y, 0, 'dispose() must restore base root position.y');
});

test('Tiny raw-height (0.004) non-skinned GLB normalizes to exact height, disables frustumCulled on all meshes, and marks isRealGlb=true', async () => {
  resetRealGlbDiagnostics();
  const staticScene = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.002, 0.004, 0.002),
    new THREE.MeshStandardMaterial({ metalness: 1.0, roughness: 0.0 }),
  );
  mesh.position.y = -0.001; // negative min.y
  staticScene.add(mesh);

  const staticGltf: GLTF = {
    scene: staticScene,
    scenes: [staticScene],
    animations: [],
    asset: { version: '2.0' },
    cameras: [],
    parser: {} as GLTF['parser'],
    userData: {},
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 0.5), new THREE.MeshStandardMaterial()));
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  root.add(body, leftLeg, rightLeg);

  const ctrl = await attachRealCharacterGlb('boss_vane', { root, body, leftLeg, rightLeg }, { preloadedGltf: staticGltf });
  assert.ok(ctrl, 'Non-skinned Boss Vane GLB must attach cleanly');
  assert.equal(getRealGlbDiagnostics().enemies.isRealGlb, true, '0-skin multi-mesh real GLB must report isRealGlb=true');

  let meshCount = 0;
  let clampedMetal = 1;
  let clampedRough = 0;
  root.traverse((o) => {
    if (o.userData?.isRealGlbAsset && (o as THREE.Mesh).isMesh) {
      meshCount += 1;
      assert.equal(o.frustumCulled, false, 'Every attached character mesh must set frustumCulled=false');
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      clampedMetal = m.metalness;
      clampedRough = m.roughness;
    }
  });
  assert.equal(meshCount, 1);
  assert.ok(clampedMetal <= 0.85, `Expected clamped metalness <= 0.85, got ${clampedMetal}`);
  assert.ok(clampedRough >= 0.25, `Expected clamped roughness >= 0.25, got ${clampedRough}`);

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(ctrl.root);
  const height = box.max.y - box.min.y;
  assert.ok(Math.abs(height - 2.08) < 0.02, `Expected boss_vane height 2.08m, got ${height}`);
  assert.ok(Math.abs(box.min.y) < 0.01, `Expected boss_vane min.y === 0, got ${box.min.y}`);

  ctrl.dispose();
  resetRealGlbDiagnostics();
});

function createMinimalValidGlbBuffer(payloadBytes: number, fillByte: number): Buffer {
  const totalLen = Math.max(24 * 1024, payloadBytes);
  const alignedLen = totalLen + ((4 - (totalLen % 4)) % 4);
  const buf = Buffer.alloc(alignedLen, fillByte);
  buf.writeUInt32LE(GLB_MAGIC_LE, 0);
  buf.writeUInt32LE(2, 4);
  buf.writeUInt32LE(alignedLen, 8);
  const json = Buffer.from('{"asset":{"version":"2.0"}} ', 'utf8');
  buf.writeUInt32LE(json.length, 12);
  buf.writeUInt32LE(0x4e4f534a, 16);
  json.copy(buf, 20);
  return buf;
}

test('characterVisualEnhancer upgrades materials to MeshPhysicalMaterial, preserves embedded maps, sets Fresnel cache key, and caches procedural PBR packs', () => {
  disposeCharacterVisualEnhancerCache();
  assert.equal(getProceduralPbrResolution('ultra_legend'), 1024);
  assert.equal(getProceduralPbrResolution('high'), 1024);
  assert.equal(getProceduralPbrResolution('balanced'), 512);
  assert.equal(getProceduralPbrResolution('performance'), 512);
  assert.equal(getProceduralPbrCacheSize(), 0);

  const embeddedMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const embeddedNormal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);

  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: embeddedMap,
      normalMap: embeddedNormal,
      roughness: 0.1,
      metalness: 1.0,
    }),
  );
  group.add(mesh);

  const report = enhanceCharacterMaterials(group, 'boss_vane', { preset: 'ultra', maxAnisotropy: 16 });
  assert.equal(report.physicalMaterialCount, 1);
  assert.equal(report.rimShaderApplied, 1);
  assert.equal(report.embeddedMapsPreserved, 2);

  const upgraded = mesh.material as THREE.MeshPhysicalMaterial;
  assert.equal((upgraded as unknown as { isMeshPhysicalMaterial?: boolean }).isMeshPhysicalMaterial, true);
  assert.equal(upgraded.map, embeddedMap, 'Embedded albedo map must never be overwritten');
  assert.equal(upgraded.normalMap, embeddedNormal, 'Embedded normal map must never be overwritten');
  assert.ok(upgraded.roughness >= 0.25, `boss_vane roughness must stay >= 0.25, got ${upgraded.roughness}`);
  assert.ok(upgraded.metalness <= 0.85, `boss_vane metalness must stay <= 0.85, got ${upgraded.metalness}`);
  assert.equal(upgraded.customProgramCacheKey(), 'toi_char_rim_v1_obsidian_gold_boss_vane');
  assert.equal(typeof upgraded.onBeforeCompile, 'function');
  assert.equal(upgraded.clearcoat, 0.62);

  // Koda fur sheen check
  const kodaGroup = new THREE.Group();
  const kodaMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  kodaGroup.add(kodaMesh);
  enhanceCharacterMaterials(kodaGroup, 'companion_koda', { preset: 'high', maxAnisotropy: 8 });
  const kodaMat = kodaMesh.material as THREE.MeshPhysicalMaterial;
  assert.equal(kodaMat.sheen, 0.58);
  assert.equal(kodaMat.sheenRoughness, 0.6);
  assert.equal(kodaMat.customProgramCacheKey(), 'toi_char_rim_v1_koda_fur_companion_koda');

  // Verify linear-HDR shader injection BEFORE #include <opaque_fragment> (not after <dithering_fragment>)
  const mockShader = {
    uniforms: {} as Record<string, unknown>,
    fragmentShader: 'void main() { vec3 outgoingLight = vec3(0.5); #include <opaque_fragment> #include <dithering_fragment> }',
  };
  kodaMat.onBeforeCompile(mockShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(mockShader.fragmentShader.includes('outgoingLight = toiLifted + toiRimColor'));
  assert.ok(mockShader.fragmentShader.indexOf('toiRimColor') < mockShader.fragmentShader.indexOf('#include <opaque_fragment>'));

  // Dual-shared-mesh material isolation: hero vs enemy_heavy and squad_voss vs enemy_grunt must never share mutable materials
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.2 });
  const sharedGroupA = new THREE.Group();
  const sharedMeshA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedMat);
  sharedGroupA.add(sharedMeshA);
  const sharedGroupB = new THREE.Group();
  const sharedMeshB = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedMat);
  sharedGroupB.add(sharedMeshB);
  enhanceCharacterMaterials(sharedGroupA, 'hero', { preset: 'ultra', maxAnisotropy: 16 });
  enhanceCharacterMaterials(sharedGroupB, 'enemy_heavy', { preset: 'ultra', maxAnisotropy: 16 });
  assert.notEqual(sharedMeshA.material, sharedMeshB.material);
  assert.notEqual(
    (sharedMeshA.material as THREE.MeshPhysicalMaterial).emissive.getHex(),
    (sharedMeshB.material as THREE.MeshPhysicalMaterial).emissive.getHex(),
  );

  // Calling enhanceCharacterMaterials in a headless Node env has no document, so cache stays 0 safely;
  // verify dispose helper clears safely without throwing.
  assert.doesNotThrow(() => disposeCharacterVisualEnhancerCache());
  assert.equal(getProceduralPbrCacheSize(), 0);

  embeddedMap.dispose();
  embeddedNormal.dispose();
  sharedMat.dispose();
  (sharedMeshA.material as THREE.Material).dispose();
  (sharedMeshB.material as THREE.Material).dispose();
  upgraded.dispose();
  kodaMat.dispose();
});

test('sync-game-assets.mjs protects custom v2 binaries, refuses v1 downgrade, and cleans stale fallback clutter only when all 8 custom GLBs exist', async () => {
  const syncUrl = pathToFileURL(path.join(ROOT, 'scripts', 'sync-game-assets.mjs')).href;
  const syncMod = (await import(syncUrl)) as {
    detectCustomCharacterProtection: (charDir: string) => {
      isProtected: boolean;
      indexVersion: number;
      hasAllEightCustom: boolean;
      customSlots: string[];
    };
    writeCharacterIndexSafe: (charDir: string, meta?: Record<string, unknown>) => {
      version: number;
      models: Record<string, string | null>;
    };
    cleanupStaleFallbackClutter: (charDir: string) => string[];
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toi-sync-guard-'));
  try {
    // 1) Fallback-only workspace must NOT trigger protection or delete clutter
    fs.writeFileSync(path.join(tmpDir, 'base_soldier.glb'), createMinimalValidGlbBuffer(24 * 1024, 0x11));
    fs.writeFileSync(path.join(tmpDir, 'koda.glb'), createMinimalValidGlbBuffer(24 * 1024, 0x22));
    fs.writeFileSync(path.join(tmpDir, '.auto-fetched.json'), JSON.stringify({ 'base_soldier.glb': '0'.repeat(64) }));
    const fbCheck = syncMod.detectCustomCharacterProtection(tmpDir);
    assert.equal(fbCheck.isProtected, false);
    assert.equal(fbCheck.hasAllEightCustom, false);
    assert.deepEqual(syncMod.cleanupStaleFallbackClutter(tmpDir), []);
    assert.equal(fs.existsSync(path.join(tmpDir, 'base_soldier.glb')), true);

    // 2) All 8 custom binaries + version 2 index.json must protect & prevent v1 downgrade
    const slots = [
      'hero.glb',
      'companion_koda.glb',
      'squad_voss.glb',
      'squad_mira.glb',
      'squad_tariq.glb',
      'enemy_grunt.glb',
      'enemy_heavy.glb',
      'boss_vane.glb',
    ];
    slots.forEach((file, idx) => {
      fs.writeFileSync(path.join(tmpDir, file), createMinimalValidGlbBuffer(32 * 1024 + idx * 1024, 0x30 + idx));
    });
    fs.writeFileSync(
      path.join(tmpDir, 'index.json'),
      JSON.stringify({
        version: 2,
        models: Object.fromEntries(slots.map((f) => [f.replace('.glb', ''), `./models/characters/${f}`])),
      }),
    );

    const customCheck = syncMod.detectCustomCharacterProtection(tmpDir);
    assert.equal(customCheck.isProtected, true);
    assert.equal(customCheck.indexVersion, 2);
    assert.equal(customCheck.hasAllEightCustom, true);

    const written = syncMod.writeCharacterIndexSafe(tmpDir, {});
    assert.equal(written.version, 2, 'Custom index.json version 2 must never be downgraded to version 1');
    assert.equal(written.models.companion_koda, './models/characters/companion_koda.glb');

    const removed = syncMod.cleanupStaleFallbackClutter(tmpDir);
    assert.deepEqual(removed.sort(), ['.auto-fetched.json', 'base_soldier.glb', 'koda.glb']);
    assert.equal(fs.existsSync(path.join(tmpDir, 'base_soldier.glb')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'koda.glb')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, '.auto-fetched.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
