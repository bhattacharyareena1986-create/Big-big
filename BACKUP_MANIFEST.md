# THRONE OF IMMORTALS — PERMANENT FEATURE LOCK & BACKUP MANIFEST

## 0. FUTURE-PROMPT SHIELD HEADER (COPY-PASTE RULE BLOCK)
```text
MANDATORY PRE-EDIT RULE FOR ALL AI SESSIONS:
1. Read BACKUP_MANIFEST.md completely BEFORE proposing or editing any file in this repository.
2. Every feature marked LOCKED in the Master Feature Inventory Table below is permanently protected.
3. NEVER downgrade, cap, or throttle render resolution (pixelRatio) on Preset 4 ("ULTRA RESOLUTION") or Preset 5 ("ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL").
4. NEVER remove or break English Settings UI, Bengali story/KAVACH/Squad TTS (AndroidNativeTTS + Web Speech + Subtitles), Operator Armory, Squad/Koda AI, Mistfall River swimming, or Valkyrie-9 Helicopter.
5. Apply surgical, additive edits only; if a user prompt conflicts with a LOCKED feature, preserve the LOCKED feature and ask before deleting anything.
```

---

## 1. Master Feature Inventory Table (`LOCKED`)

| Feature / System | Exact File Path(s) | Key Functions / Components | Lock Status |
|---|---|---|---|
| **Main Menu & Opening Promotional Trailer** | `src/components/MainMenu.tsx`, `src/components/StartupLogoIntro.tsx`, `src/components/TitleLockup.tsx`, `src/game/engine.ts` | `MainMenu`, `StartupLogoIntro`, `TitleLockup`, `skipTrailer()`, `replayTrailer()`, `startNewGame()` | `LOCKED` |
| **Operator Armory (Live 3D Preview, Presets 1/2/3, Outfit / Weapon / Accessory / Squad Tabs)** | `src/components/GameModals.tsx`, `src/game/data.ts`, `src/game/models.ts`, `src/game/engine.ts` | `OUTFIT_CATALOG`, `WEAPON_SKIN_CATALOG`, `ACCESSORY_CATALOG`, `setCustomizationPreview()`, `applyCustomization()` | `LOCKED` |
| **Squad Characters (`IMMORTAL-0`, `NIGHTINGALE`, `VIPER-4`, `ANVIL`) & Koda (German Shepherd)** | `src/game/data.ts`, `src/game/models.ts`, `src/game/engine.ts`, `src/components/GameHUD.tsx` | `INITIAL_SQUAD`, `buildOperatorModel()`, `buildKodaModel()`, `petKoda()`, `feedKoda()`, `commandKoda()`, `orderSquad()`, `triggerKodaScoutCommand()` | `LOCKED` |
| **Enemy Factions (`iron_directorate`, `ash_marauders`, `obsidian_syndicate`) & Boss Colonel Merek Vane** | `src/game/data.ts`, `src/game/models.ts`, `src/game/engine.ts`, `src/components/GameHUD.tsx` | `buildEnemyModel()`, `ENEMY_FACTION_META`, 3-phase Colonel Vane boss encounter & `[data-testid="hud-boss-bar"]` | `LOCKED` |
| **Combat Loop (`VX-47 CARBINE`, `M98 Spectre`, `Kestrel-9`, `M-84`, `CRITICAL HEADSHOT 2.0×`, Kill Feed, Dialogue UI)** | `src/game/engine.ts`, `src/components/GameHUD.tsx`, `src/components/DialogueOverlay.tsx`, `src/components/TitleLockup.tsx` | `fireWeapon()`, `damageEnemy()`, `CrosshairSvg`, `[data-testid="tactical-kill-feed"]`, `DialogueOverlay` | `LOCKED` |
| **Tactical Mechanics (TPS/FPS Toggle, Flashlight, NVG, Mistfall River Swimming `SWIM O2 100%`, `Valkyrie-9` Helicopter)** | `src/game/engine.ts`, `src/game/water.ts`, `src/game/helicopter.ts`, `src/components/GameHUD.tsx` | `toggleCameraMode()`, `cycleVisionMode()`, `MistfallWaterRig`, `ValkyrieHelicopterRig`, `setTouchVehicleLift()` | `LOCKED` |
| **AAA Alpine PBR Environment (Organic Conifers, 15,200+ Wind/Player-Bend Grass, Triplanar Cliffs, Wet Mud Puddles)** | `src/game/terrain.ts`, `src/game/models.ts`, `src/game/textures.ts`, `src/game/shaders.ts` | `buildAlpineTerrain()`, `computeTerrainPuddleRoughness()`, `buildOrganicConiferCanopy()`, `attachWindSway()`, `computeCasSharpenWeight()` | `LOCKED` |
| **Enemy Death Collapse (`0.62s`) + Rising Soul Wisp (`0.2s–4.2s`) + `5.0s` Ground Persistence & GPU Disposal** | `src/game/rules.ts`, `src/game/engine.ts` | `ENEMY_DEATH_CONFIG`, `computeEnemyDeathPhase()`, `SoulWispEffect`, `disposeEnemyInstance()` | `LOCKED` |
| **Smart Low-Health Edge-Only Red Vignette (`HP <= 35%`, Center 65% Clear) & Outer-18% Animated Raindrops** | `src/game/rules.ts`, `src/components/GameHUD.tsx`, `src/index.css` | `computeLowHealthVignetteOpacity()`, `[data-testid="low-health-vignette"]`, `EDGE_RAINDROPS`, `[data-testid="edge-raindrop-overlay"]` | `LOCKED` |
| **Functional Health Medkit System (`3/5` Inventory, `30%` 3D Pickup Drop, `1.5s` Circular Heal Ring `+45 HP`)** | `src/game/rules.ts`, `src/game/engine.ts`, `src/components/GameHUD.tsx`, `src/App.tsx` | `MEDKIT_CONFIG`, `applyMedkitHeal()`, `useMedkit()`, `updateMedkitPickups()`, `[data-testid="btn-hud-medkit"]` | `LOCKED` |
| **Squad Teammate Command Menu (`SQUAD CMD` 4-Button Pill Menu) & Live Bengali Radio Replies** | `src/game/rules.ts`, `src/game/engine.ts`, `src/components/GameHUD.tsx`, `src/App.tsx` | `SQUAD_COMMAND_REPLIES`, `[data-testid="btn-squad-cmd"]`, `[data-testid="squad-cmd-menu"]`, `[data-testid="squad-radio-banner"]` | `LOCKED` |
| **Permanent 3-Tier Bengali TTS Engine (`AndroidNativeTTS` + Web Speech + Subtitles) & Audio Settings Diagnostics** | `android/app/src/main/java/com/throneofimmortals/game/MainActivity.java`, `src/game/bengaliVoice.ts`, `src/components/GameModals.tsx` | `AndroidNativeTTS.speak()`, `flushPendingSpeechIfAny()`, `AudioAttributes.USAGE_GAME`, `CHARACTER_VOICE_PROFILES`, `[data-testid="btn-test-bengali-voice"]` | `LOCKED` |
| **Mobile Stability, Auto-Best All Settings, Stuck-Joystick Reset, Modal 3D Pause, Custom Launcher Icon & Zero `VITE_*`** | `src/game/rules.ts`, `src/game/engine.ts`, `src/components/LandscapeGuard.tsx`, `android-resources/res/mipmap-*` | `buildAutoBestSettingsProfile()`, `migrateAutoBestSettings()`, `resetActiveInputStates()`, `setRenderPaused()`, `disposePostProcessing()` | `LOCKED` |
| **Settings & Progress JSON Backup / Restore Utility (`localStorage` + Export/Import JSON + Reset to Auto-Best Defaults)** | `src/game/rules.ts`, `src/App.tsx`, `src/components/GameModals.tsx` | `LOCAL_BACKUP_STORAGE_KEY`, `serializeLocalProgressBackup()`, `parseLocalProgressBackup()`, `handleImportProgressBackup()` | `LOCKED` |
| **Automated GitHub APK Build & Source Backup Snapshot Workflows** | `.github/workflows/build-apk.yml`, `.github/workflows/backup-snapshot.yml` | Automated Android Debug APK release pipeline + timestamped source backup ZIP artifact & GitHub Release tag (`backup-YYYYMMDD-HHMM`) | `LOCKED` |

---

## 2. Graphics & Resolution Contract (Presets 1–5)

| Preset # | Internal ID | Exact UI Label | Render Resolution (`pixelRatio`) | Adaptive DPR Throttle | Post-Processing & Shadow Contract | Lock Status |
|---|---|---|---|---|---|---|
| **Preset 1** | `performance` | `PERFORMANCE (FAST PATH)` | `min(devicePixelRatio, 1.0) × 0.75` | Enabled | Direct fast path, `1024px` shadows, low GPU overhead | `LOCKED` |
| **Preset 2** | `balanced` | `BALANCED (60 FPS TARGET)` | `min(devicePixelRatio, 1.35)` | Enabled | Filmic tone mapping, `1024px` shadows, throttled water reflection | `LOCKED` |
| **Preset 3** | `high` | `HIGH FIDELITY (PBR + BLOOM)` | `min(devicePixelRatio, 1.75)` | Enabled | HDR Bloom + 5-tap CAS sharpening, `2048px` shadows, `1-in-3` water reflection | `LOCKED` |
| **Preset 4** | `ultra` | `ULTRA RESOLUTION` | **Full `1.0×` Native `devicePixelRatio` (Uncapped)** | **LOCKED OFF (`false`)** | Full native DPR, 5-tap CAS sharpening, HDR Bloom, `2048px` mobile / `3072px` desktop shadows, mobile GTAO disabled | `LOCKED` |
| **Preset 5** | `ultra_legend` | `ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL` | **Full Supersampled DPR (`2.25×`–`2.30×` Mobile / up to `3.0×` Desktop)** | **LOCKED OFF (`false`)** | Full supersampled DPR, 5-tap CAS sharpening, HDR Bloom, 15,200+ grass blades, PBR wet puddles (`roughness: 0.08`), mobile GTAO disabled (`2048px` mobile shadow cap) | `LOCKED` |
