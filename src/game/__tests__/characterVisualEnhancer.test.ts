import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  CHARACTER_ROLE_VISUAL_PROFILES,
  computeCharacterClarityDpr,
  disposeCharacterVisualEnhancerCache,
  enhanceCharacterMaterials,
  getProceduralPbrCacheSize,
  getProceduralPbrResolution,
  isPhysicalMaterialPreset,
  resolveCharacterVisualProfile,
} from '../characterVisualEnhancer';

describe('characterVisualEnhancer (2x PBR, MeshPhysicalMaterial, Fresnel Rim, DPR)', () => {
  it('selects 1024px PBR resolution on High/Ultra/Ultra Legend and 512px on Balanced/Performance', () => {
    assert.equal(getProceduralPbrResolution('ultra_legend'), 1024);
    assert.equal(getProceduralPbrResolution('ultra'), 1024);
    assert.equal(getProceduralPbrResolution('high'), 1024);
    assert.equal(getProceduralPbrResolution('balanced'), 512);
    assert.equal(getProceduralPbrResolution('performance'), 512);

    assert.equal(isPhysicalMaterialPreset('ultra_legend'), true);
    assert.equal(isPhysicalMaterialPreset('ultra'), true);
    assert.equal(isPhysicalMaterialPreset('high'), true);
    assert.equal(isPhysicalMaterialPreset('balanced'), false);
    assert.equal(isPhysicalMaterialPreset('performance'), false);
  });

  it('enforces crisp DPR caps per preset with zero blurry low-res downgrade on High/Ultra', () => {
    assert.equal(computeCharacterClarityDpr('ultra_legend', 3.0, false), 2.0);
    assert.equal(computeCharacterClarityDpr('ultra', 2.5, false), 2.0);
    assert.equal(computeCharacterClarityDpr('high', 2.5, false), 1.75);
    assert.equal(computeCharacterClarityDpr('balanced', 2.5, false), 1.35);
    assert.equal(computeCharacterClarityDpr('performance', 2.5, false), 1.0);
    assert.equal(computeCharacterClarityDpr('ultra_legend', 3.0, true), 1.0);
  });

  it('defines distinct surface packs and faction visual profiles for all 8 canonical roles', () => {
    const keys = [
      'hero',
      'companion_koda',
      'squad_voss',
      'squad_mira',
      'squad_tariq',
      'enemy_grunt',
      'enemy_heavy',
      'boss_vane',
    ];
    for (const k of keys) {
      assert.ok(CHARACTER_ROLE_VISUAL_PROFILES[k], `Missing profile for ${k}`);
    }
    assert.equal(resolveCharacterVisualProfile('companion_koda').pack, 'koda_fur');
    assert.equal(resolveCharacterVisualProfile('companion_koda').sheen, 0.58);
    assert.equal(resolveCharacterVisualProfile('companion_koda').sheenRoughness, 0.6);
    assert.equal(resolveCharacterVisualProfile('boss_vane').pack, 'obsidian_gold');
    assert.equal(resolveCharacterVisualProfile('boss_vane').emissiveIntensity, 1.8);
    assert.equal(resolveCharacterVisualProfile('enemy_heavy').pack, 'gunmetal');
    assert.equal(resolveCharacterVisualProfile('hero').pack, 'kevlar');
  });

  it('upgrades MeshStandardMaterial to MeshPhysicalMaterial, preserves embedded albedo/normal maps, clamps PBR, and binds Fresnel rim shader', () => {
    const embeddedMap = new THREE.DataTexture(new Uint8Array(4 * 4), 2, 2);
    const embeddedNormal = new THREE.DataTexture(new Uint8Array(4 * 4), 2, 2);
    const srcMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: embeddedMap,
      normalMap: embeddedNormal,
      metalness: 1.0,
      roughness: 0.05,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), srcMat);
    const group = new THREE.Group();
    group.add(mesh);

    const report = enhanceCharacterMaterials(group, 'squad_voss', {
      preset: 'ultra_legend',
      maxAnisotropy: 16,
    });

    assert.equal(report.physicalMaterialCount, 1);
    assert.equal(report.embeddedMapsPreserved, 2);
    assert.equal(report.rimShaderApplied, 1);
    assert.equal(report.anisotropyApplied, 16);

    const upgraded = mesh.material as THREE.MeshPhysicalMaterial;
    assert.equal(upgraded.isMeshPhysicalMaterial, true);
    assert.equal(upgraded.map, embeddedMap, 'Embedded GLB albedo map must NEVER be overwritten');
    assert.equal(upgraded.normalMap, embeddedNormal, 'Embedded GLB normal map must NEVER be overwritten');
    assert.equal(upgraded.map?.colorSpace, THREE.SRGBColorSpace);
    assert.equal(upgraded.normalMap?.colorSpace, THREE.NoColorSpace);
    assert.equal(upgraded.map?.anisotropy, 16);
    assert.ok(upgraded.roughness >= 0.28, `Expected roughness >= 0.28, got ${upgraded.roughness}`);
    assert.ok(upgraded.metalness <= 0.78, `Expected metalness <= 0.78, got ${upgraded.metalness}`);
    assert.equal(upgraded.userData.toiRimEnhanced, true);
    assert.ok(upgraded.customProgramCacheKey().startsWith('toi_char_rim_v1_'));

    // Cleanup safely
    disposeCharacterVisualEnhancerCache();
    assert.equal(getProceduralPbrCacheSize(), 0);
  });

  it('applies Koda canine fur sheen & keeps MeshStandardMaterial on balanced/performance presets', () => {
    const kodaGroup = new THREE.Group();
    const kodaMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.7, 0.9),
      new THREE.MeshStandardMaterial({ color: 0xb08050, roughness: 0.3, metalness: 0.5 }),
    );
    kodaGroup.add(kodaMesh);

    const ultraReport = enhanceCharacterMaterials(kodaGroup, 'companion_koda', {
      preset: 'ultra',
      maxAnisotropy: 16,
    });
    assert.equal(ultraReport.physicalMaterialCount, 1);
    const kodaPhys = kodaMesh.material as THREE.MeshPhysicalMaterial;
    assert.equal(kodaPhys.sheen, 0.58);
    assert.equal(kodaPhys.sheenRoughness, 0.6);
    assert.ok(kodaPhys.metalness <= 0.08);
    assert.ok(kodaPhys.roughness >= 0.64);

    // Performance preset keeps standard material without physical clearcoat overhead
    const perfMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.7, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x808080 }),
    );
    const perfGroup = new THREE.Group();
    perfGroup.add(perfMesh);
    const perfReport = enhanceCharacterMaterials(perfGroup, 'hero', {
      preset: 'performance',
      maxAnisotropy: 4,
    });
    assert.equal(perfReport.physicalMaterialCount, 0);
    assert.equal(perfReport.resolution, 512);
    assert.equal((perfMesh.material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial, undefined);
  });
});
