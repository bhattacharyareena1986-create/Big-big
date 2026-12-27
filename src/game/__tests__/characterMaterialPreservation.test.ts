import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  classifyCharacterMaterialPart,
  disposeCharacterVisualEnhancerCache,
  enhanceCharacterMaterials,
  isProtectedOrganicMaterial,
} from '../characterVisualEnhancer';

describe('characterMaterialPreservation (P0 face, skin, eyebrows, eyes, vertex colors & albedo lock)', () => {
  it('classifies organic parts accurately and never mistakes Eyebrows for glossy Eye', () => {
    assert.equal(classifyCharacterMaterialPart('Skin', false, false), 'skin_face');
    assert.equal(classifyCharacterMaterialPart('Haut', false, false), 'skin_face');
    assert.equal(classifyCharacterMaterialPart('Eyebrows', false, false), 'hair_brow_fur');
    assert.equal(classifyCharacterMaterialPart('Eyebrow_L', false, false), 'hair_brow_fur');
    assert.equal(classifyCharacterMaterialPart('Hair', false, false), 'hair_brow_fur');
    assert.equal(classifyCharacterMaterialPart('Eye', false, false), 'eye');
    assert.equal(classifyCharacterMaterialPart('Characters_For_Andrew:lambert1', true, false), 'embedded_albedo');
    assert.equal(classifyCharacterMaterialPart('TacticalVest', false, true), 'vertex_colored');
    assert.equal(classifyCharacterMaterialPart('Armor_Chest', false, false), 'tactical_armor');

    assert.equal(isProtectedOrganicMaterial('Skin', false, false), true);
    assert.equal(isProtectedOrganicMaterial('Haut', false, false), true);
    assert.equal(isProtectedOrganicMaterial('Eyebrows', false, false), true);
    assert.equal(isProtectedOrganicMaterial('Eye', false, false), true);
    assert.equal(isProtectedOrganicMaterial('AnyMat', true, false), true);
    assert.equal(isProtectedOrganicMaterial('AnyMat', false, true), true);
    assert.equal(isProtectedOrganicMaterial('Armor_Chest', false, false), false);
  });

  it('preserves original face/skin/hair/eyebrows/eye colors, embedded albedo maps (flipY=false), and COLOR_0 vertex colors across all 8 roles', () => {
    const roles = [
      'hero',
      'companion_koda',
      'squad_voss',
      'squad_mira',
      'squad_tariq',
      'enemy_grunt',
      'enemy_heavy',
      'boss_vane',
    ] as const;

    const skinHex = 0xd8a382;
    const hautHex = 0xc99374;
    const hairHex = 0x241c18;
    const browHex = 0x1c1512;
    const eyeHex = 0x3b2a22;
    const lambertHex = 0xf4efe8;

    for (const role of roles) {
      const group = new THREE.Group();

      const skinMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial({ name: 'Skin', color: skinHex, metalness: 0.4, roughness: 0.3 }),
      );
      const hautMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial({ name: 'Haut', color: hautHex, metalness: 0.3, roughness: 0.4 }),
      );
      const hairMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial({ name: 'Hair', color: hairHex, metalness: 0.2, roughness: 0.3 }),
      );
      const browMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.04, 0.04),
        new THREE.MeshStandardMaterial({ name: 'Eyebrows', color: browHex, metalness: 0.3, roughness: 0.2 }),
      );
      const eyeMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.03, 8, 8),
        new THREE.MeshStandardMaterial({ name: 'Eye', color: eyeHex, metalness: 0.5, roughness: 0.5 }),
      );

      const embeddedAlbedo = new THREE.DataTexture(new Uint8Array([220, 180, 150, 255]), 1, 1);
      embeddedAlbedo.flipY = true; // Must be restored to false for GLB UV orientation
      const lambertMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.3, 0.3),
        new THREE.MeshStandardMaterial({
          name: 'Characters_For_Andrew:lambert1',
          color: lambertHex,
          map: embeddedAlbedo,
          metalness: 0.6,
          roughness: 0.2,
        }),
      );

      const vcGeo = new THREE.BoxGeometry(0.3, 0.3, 0.3);
      const posAttr = vcGeo.attributes.position;
      const vcColors = new Float32Array(posAttr.count * 3).fill(0.75);
      vcGeo.setAttribute('color', new THREE.BufferAttribute(vcColors, 3));
      const vcMesh = new THREE.Mesh(
        vcGeo,
        new THREE.MeshStandardMaterial({ name: 'Uniform_Base', color: 0xffffff, metalness: 0.5 }),
      );

      const armorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.4, 0.4),
        new THREE.MeshStandardMaterial({ name: 'Tactical_Armor_Plate', color: 0x3b444f, roughness: 0.4 }),
      );

      group.add(skinMesh, hautMesh, hairMesh, browMesh, eyeMesh, lambertMesh, vcMesh, armorMesh);

      enhanceCharacterMaterials(group, role, {
        preset: 'ultra_legend',
        maxAnisotropy: 8,
      });

      const skinMat = skinMesh.material as THREE.MeshPhysicalMaterial;
      const hautMat = hautMesh.material as THREE.MeshPhysicalMaterial;
      const hairMat = hairMesh.material as THREE.MeshPhysicalMaterial;
      const browMat = browMesh.material as THREE.MeshPhysicalMaterial;
      const eyeMat = eyeMesh.material as THREE.MeshPhysicalMaterial;
      const lambertMat = lambertMesh.material as THREE.MeshPhysicalMaterial;
      const vcMat = vcMesh.material as THREE.MeshPhysicalMaterial;
      const armorMat = armorMesh.material as THREE.MeshPhysicalMaterial;

      // Exact original color preservation on organic & mapped surfaces (no blue/red/purple body wash)
      assert.equal(skinMat.color.getHex(), skinHex, `${role}: Skin color must remain untouched`);
      assert.equal(hautMat.color.getHex(), hautHex, `${role}: Haut color must remain untouched`);
      assert.equal(hairMat.color.getHex(), hairHex, `${role}: Hair color must remain untouched`);
      assert.equal(browMat.color.getHex(), browHex, `${role}: Eyebrows color must remain untouched`);
      assert.equal(eyeMat.color.getHex(), eyeHex, `${role}: Eye color must remain untouched`);
      assert.equal(lambertMat.color.getHex(), lambertHex, `${role}: lambert color must remain untouched`);

      // Zero fake metallic sheen on skin/face/hair/eyebrows/eyes/mapped/vertex-colored meshes
      assert.equal(skinMat.metalness, 0);
      assert.equal(hautMat.metalness, 0);
      assert.equal(hairMat.metalness, 0);
      assert.equal(browMat.metalness, 0);
      assert.equal(eyeMat.metalness, 0);
      assert.equal(lambertMat.metalness, 0);
      assert.equal(vcMat.metalness, 0);

      // No procedural kevlar normal/roughness maps injected onto organic parts
      assert.equal(skinMat.normalMap, null);
      assert.equal(skinMat.roughnessMap, null);
      assert.equal(browMat.normalMap, null);
      assert.equal(eyeMat.normalMap, null);

      // Eyebrows stay matte (>= 0.7), eyes stay wet/glossy (<= 0.16 + clearcoat)
      assert.ok(browMat.roughness >= 0.7, `Eyebrows roughness expected >= 0.7, got ${browMat.roughness}`);
      assert.equal(browMat.clearcoat, 0);
      assert.ok(eyeMat.roughness <= 0.16, `Eye roughness expected <= 0.16, got ${eyeMat.roughness}`);
      assert.ok(eyeMat.clearcoat >= 0.3, `Eye clearcoat expected >= 0.3, got ${eyeMat.clearcoat}`);

      // Embedded GLB albedo texture preserves orientation & sRGB space
      assert.equal(lambertMat.map, embeddedAlbedo);
      assert.equal(lambertMat.map?.flipY, false);
      assert.equal(lambertMat.map?.colorSpace, THREE.SRGBColorSpace);

      // COLOR_0 vertex colors stay enabled & geometry attribute preserved
      assert.equal(vcMat.vertexColors, true);
      assert.ok(vcMesh.geometry.attributes.color);

      // Boss Vane retains signature core glow on armor surfaces
      if (role === 'boss_vane') {
        assert.equal(armorMat.emissiveIntensity, 1.8);
      } else {
        assert.ok(armorMat.emissiveIntensity <= 0.25);
      }
    }

    disposeCharacterVisualEnhancerCache();
  });
});
