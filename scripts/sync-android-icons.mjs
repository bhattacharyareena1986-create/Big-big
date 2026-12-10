import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const sourceResDir = path.join(repoRoot, 'android-resources', 'res');
const targetResDir = path.resolve(
  process.argv[2] || path.join(repoRoot, 'android', 'app', 'src', 'main', 'res'),
);
const manifestPath = path.resolve(targetResDir, '..', 'AndroidManifest.xml');

const REQUIRED_RELATIVE_FILES = [
  'xml/network_security_config.xml',
  'values/ic_launcher_background.xml',
  'mipmap-anydpi-v26/ic_launcher.xml',
  'mipmap-anydpi-v26/ic_launcher_round.xml',
  'mipmap-mdpi/ic_launcher.png',
  'mipmap-mdpi/ic_launcher_foreground.png',
  'mipmap-mdpi/ic_launcher_round.png',
  'mipmap-hdpi/ic_launcher.png',
  'mipmap-hdpi/ic_launcher_foreground.png',
  'mipmap-hdpi/ic_launcher_round.png',
  'mipmap-xhdpi/ic_launcher.png',
  'mipmap-xhdpi/ic_launcher_foreground.png',
  'mipmap-xhdpi/ic_launcher_round.png',
  'mipmap-xxhdpi/ic_launcher.png',
  'mipmap-xxhdpi/ic_launcher_foreground.png',
  'mipmap-xxhdpi/ic_launcher_round.png',
  'mipmap-xxxhdpi/ic_launcher.png',
  'mipmap-xxxhdpi/ic_launcher_foreground.png',
  'mipmap-xxxhdpi/ic_launcher_round.png',
];

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(sourceResDir)) {
  fail(`Official Android icon resources directory not found at ${sourceResDir}`);
}
if (!fs.existsSync(targetResDir)) {
  fail(`Target Android res directory not found at ${targetResDir}`);
}

for (const rel of REQUIRED_RELATIVE_FILES) {
  const srcFile = path.join(sourceResDir, rel);
  if (!fs.existsSync(srcFile) || fs.statSync(srcFile).size === 0) {
    fail(`Missing or empty generated icon resource: ${srcFile}`);
  }
}

// Remove default Capacitor/Android template vector & webp launcher icons so no stale default icon remains
const staleFiles = [
  path.join(targetResDir, 'drawable', 'ic_launcher_background.xml'),
  path.join(targetResDir, 'drawable-v24', 'ic_launcher_foreground.xml'),
];
for (const stale of staleFiles) {
  if (fs.existsSync(stale)) {
    fs.unlinkSync(stale);
  }
}

for (const entry of fs.readdirSync(targetResDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || !entry.name.startsWith('mipmap-')) continue;
  const dirPath = path.join(targetResDir, entry.name);
  for (const file of fs.readdirSync(dirPath)) {
    if (file.startsWith('ic_launcher') && file.endsWith('.webp')) {
      fs.unlinkSync(path.join(dirPath, file));
    }
  }
}

// Copy all 18 official adaptive & legacy launcher icon resources into target res/
for (const rel of REQUIRED_RELATIVE_FILES) {
  const srcFile = path.join(sourceResDir, rel);
  const dstFile = path.join(targetResDir, rel);
  fs.mkdirSync(path.dirname(dstFile), { recursive: true });
  fs.copyFileSync(srcFile, dstFile);
}

// Verify and ensure AndroidManifest.xml references @mipmap/ic_launcher and @mipmap/ic_launcher_round
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  const setAttr = (tag, attr, value) => {
    const pattern = new RegExp(`\\b${attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}="[^"]*"`);
    const replacement = `${attr}="${value}"`;
    if (pattern.test(tag)) return tag.replace(pattern, replacement);
    return tag.endsWith('/>') ? `${tag.slice(0, -2)} ${replacement}/>` : `${tag.slice(0, -1)} ${replacement}>`;
  };

  let patched = false;
  xml = xml.replace(/<application\b[^>]*>/, (tag) => {
    patched = true;
    let updated = setAttr(tag, 'android:icon', '@mipmap/ic_launcher');
    updated = setAttr(updated, 'android:roundIcon', '@mipmap/ic_launcher_round');
    updated = setAttr(updated, 'android:networkSecurityConfig', '@xml/network_security_config');
    return updated;
  });

  if (!patched) {
    fail(`Could not locate <application> element in ${manifestPath}`);
  }

  // Ensure Android 11+ (API 30+) package visibility for installed TextToSpeech engines without adding permissions
  if (!xml.includes('android.intent.action.TTS_SERVICE')) {
    const ttsIntentXml =
      '        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>';
    if (xml.includes('</queries>')) {
      xml = xml.replace('</queries>', `${ttsIntentXml}\n    </queries>`);
    } else {
      xml = xml.replace(
        '</manifest>',
        `    <queries>\n${ttsIntentXml}\n    </queries>\n</manifest>`,
      );
    }
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log(`Synced ${REQUIRED_RELATIVE_FILES.length} official Android launcher icon resources into ${targetResDir} and verified AndroidManifest.xml (including TTS_SERVICE query).`);
} else {
  console.log(`Synced ${REQUIRED_RELATIVE_FILES.length} official Android launcher icon resources into ${targetResDir}.`);
}
