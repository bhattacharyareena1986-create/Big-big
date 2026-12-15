import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeHealthScore,
  computePercentileLowFps,
  formatClockMMSS,
  formatElapsedTimestamp,
  isAuthorizedVipName,
  validateOwnerPasscode,
  type GeminiLiveTestReport,
} from './geminiTelemetryStore';
import {
  buildGeminiLiveTestPdfBytes,
  formatGeminiReportAsText,
  GEMINI_PDF_FILENAME,
  sanitizePdfWinAnsi,
} from './geminiPdfReport';

function createSampleReport(stepCount = 4): GeminiLiveTestReport {
  return {
    reportTitle: 'Gemini Live Test Report',
    fileName: 'Gemini Live Test Report.pdf',
    generatedAtIso: '2026-12-13T10:00:00.000Z',
    gameTitle: 'Throne of Immortals',
    mode: 'AUTO_SCREEN_TEST',
    healthScore: 9.2,
    durationSec: 18,
    deviceAndWebGL: {
      userAgent: 'Mozilla/5.0 (Linux; Android 11) Chrome/120',
      viewport: '844x390',
      orientation: 'landscape',
      devicePixelRatio: 2,
      effectivePixelRatio: 1.25,
      webglVersion: 'WebGL2',
      isSoftwareGl: false,
      gpuRenderer: 'Adreno (TM) 650',
      gpuVendor: 'Qualcomm',
      maxTextureSize: 8192,
      graphicsQuality: 'balanced',
      useComposerActive: false,
      touchCapable: true,
    },
    performanceSummary: {
      bootTimeMs: 420,
      menuFps: 59,
      gameplayAvgFps: 56,
      gameplay1PctLowFps: 44,
      minFps: 41,
      avgFrameTimeMs: 17.8,
      maxFrameTimeMs: 42.1,
      jankPercent: 2.1,
      lagSpikeCount: 1,
      freezeCount: 0,
      longTaskSupported: true,
      longTaskCount: 1,
      maxLongTaskMs: 62,
      totalBlockingTimeMs: 12,
      drawCalls: 48,
      triangles: 28400,
      geometries: 112,
      textures: 19,
      geometriesDelta: 0,
      texturesDelta: 0,
      memoryMb: 'UNSUPPORTED_ON_DEVICE',
      memoryLimitMb: 'UNSUPPORTED_ON_DEVICE',
      totalTaps: 14,
      avgTapLatencyMs: 22,
      maxTapLatencyMs: 49,
      droppedTapSuspectsCount: 0,
    },
    testSteps: Array.from({ length: stepCount }, (_, i) => ({
      id: `step_${i + 1}`,
      phase: `PHASE ${(i % 7) + 1}`,
      module: 'UI Audit',
      target: `Target Control #${i + 1} (Safe)`,
      status: i === 2 ? 'WARN' : 'PASS',
      latencyMs: 14 + i,
      detail: `Verified bounding box & responsiveness for item ${i + 1} — ok`,
      severity: i === 2 ? 'P2 POLISH' : 'OK',
    })),
    confirmedIssues: [
      {
        severity: 'P2 POLISH',
        module: 'HUD Layout',
        title: 'Minor button spacing note',
        evidence: 'Overlap 4% on 844x390',
        fixHint: 'Increase margin by 4px.',
        timestamp: '[00:08.3]',
      },
    ],
    lagSpikes: [
      {
        timestamp: '[00:04.2]',
        elapsedMs: 4200,
        durationMs: 64,
        severity: 'MAJOR_LAG_SPIKE',
        phase: 'playing',
        activeModal: null,
      },
    ],
    tapEvents: [],
    runtimeErrors: [],
    userFlaggedMoments: [
      {
        timestamp: '[00:09.1]',
        elapsedMs: 9100,
        fps: 55,
        phase: 'playing',
        drawCalls: 48,
        lastButton: 'menu-gemini-testing-btn',
        note: 'Manual checkpoint flag',
      },
    ],
  };
}

test('validateOwnerPasscode enforces exact owner passcode with case/trim and Android IME Unicode tolerance', () => {
  assert.equal(validateOwnerPasscode('sandeep'), true);
  assert.equal(validateOwnerPasscode('SANDEEP'), true);
  assert.equal(validateOwnerPasscode('Sandeep'), true);
  assert.equal(validateOwnerPasscode('  SaNdEeP  '), true);
  assert.equal(validateOwnerPasscode('  Sandeep\u200B '), true);
  assert.equal(validateOwnerPasscode('\u00A0sandeep\uFEFF'), true);
  assert.equal(validateOwnerPasscode('\u200Csandeep\u2060\r\n'), true);
  assert.equal(validateOwnerPasscode(''), false);
  assert.equal(validateOwnerPasscode('   '), false);
  assert.equal(validateOwnerPasscode('\u200B\uFEFF'), false);
  assert.equal(validateOwnerPasscode('sandeep123'), false);
  assert.equal(validateOwnerPasscode('owner'), false);
});

test('isAuthorizedVipName handles Android IME zero-width spaces, NBSP, BOM, and fullwidth characters cleanly', () => {
  for (const [input, expected] of [
    ['Sandeep', 'Sandeep'],
    ['  Sandeep\u200B ', 'Sandeep'],
    ['\u00A0sandeep\uFEFF', 'Sandeep'],
    ['\u200Bসন্দীপ\uFEFF', 'Sandeep'],
    ['  Shreyan\u200B ', 'Shreyan'],
    ['\u00A0Kairabh\uFEFF', 'Kairabh'],
  ] as const) {
    const res = isAuthorizedVipName(input);
    assert.equal(res.matched, true, `expected Android IME match for ${JSON.stringify(input)}`);
    assert.equal(res.canonicalName, expected);
  }
});

test('isAuthorizedVipName matches Sandeep, Shreyan, and Kairabh across English variants, full names, typos, and Bengali spellings', () => {
  // Sandeep variants, full name, typo, Bengali
  for (const name of [
    'Sandeep',
    '  sandip  ',
    'Sandeep Bhattacharya',
    'sondeep',
    'Sundeep',
    'Sandepe',
    'Sndip',
    'সন্দীপ',
    'সন্দিপ',
  ]) {
    const res = isAuthorizedVipName(name);
    assert.equal(res.matched, true, `expected match for "${name}"`);
    assert.equal(res.canonicalName, 'Sandeep', `expected canonical Sandeep for "${name}"`);
  }

  // Shreyan variants, typo, Bengali
  for (const name of [
    'Shreyan',
    'Shryan',
    'Sreyan',
    'Shreyaan',
    'Shryon',
    'Shryean',
    'Shreyan Roy',
    'শ্রেয়ান',
    'শ্রেয়ান',
    'শ্রেয়ন',
  ]) {
    const res = isAuthorizedVipName(name);
    assert.equal(res.matched, true, `expected match for "${name}"`);
    assert.equal(res.canonicalName, 'Shreyan', `expected canonical Shreyan for "${name}"`);
  }

  // Kairabh variants, typo, Bengali
  for (const name of [
    'Kairabh',
    'Kairav',
    'Kairab',
    'Koirab',
    'Koyrav',
    'Kaerab',
    'Kairba',
    'Cairav',
    'Kairabh Sen',
    'কৈরব',
    'কৈরভ',
  ]) {
    const res = isAuthorizedVipName(name);
    assert.equal(res.matched, true, `expected match for "${name}"`);
    assert.equal(res.canonicalName, 'Kairabh', `expected canonical Kairabh for "${name}"`);
  }
});

test('isAuthorizedVipName strictly rejects unauthorized and unrelated names', () => {
  for (const name of [
    '',
    '   ',
    'Rahul',
    'Rohit',
    'Admin',
    'Guest',
    'Test',
    'Amit',
    'Sam',
    'Karan',
    'Kiran',
    'Kabir',
    'Saurav',
    'Sanjay',
    'Suman',
    'Shivam',
  ]) {
    const res = isAuthorizedVipName(name);
    assert.equal(res.matched, false, `expected rejection for "${name}", got ${res.canonicalName}`);
  }
});

test('computePercentileLowFps accurately computes steady and spiky frame pacing', () => {
  const empty = new Float32Array(10);
  const scratch = new Float32Array(300);
  const emptyRes = computePercentileLowFps(empty, 0, scratch);
  assert.equal(emptyRes.avgFps, 0);
  assert.equal(emptyRes.onePercentLowFps, 0);

  const steady = new Float32Array(100).fill(16.6667);
  const steadyRes = computePercentileLowFps(steady, 100, scratch);
  assert.equal(steadyRes.avgFps, 60);
  assert.equal(steadyRes.onePercentLowFps, 60);
  assert.equal(steadyRes.jankPercent, 0);

  const spiky = new Float32Array(100).fill(16.67);
  spiky[98] = 80;
  spiky[99] = 100;
  const spikyRes = computePercentileLowFps(spiky, 100, scratch);
  assert.ok(spikyRes.onePercentLowFps <= 15, `expected low 1% FPS, got ${spikyRes.onePercentLowFps}`);
  assert.equal(spikyRes.jankPercent, 2);
});

test('computeHealthScore penalizes defects accurately and clamps between 0 and 10', () => {
  const perfect = computeHealthScore([]);
  assert.equal(perfect, 10);

  const degraded = computeHealthScore([
    { severity: 'P0 CRITICAL' },
    { severity: 'P1 MAJOR' },
    { severity: 'P1 MAJOR' },
    { severity: 'P2 POLISH' },
  ]);
  assert.equal(degraded, 6.4);

  const catastrophic = computeHealthScore([
    { severity: 'P0 CRITICAL' },
    { severity: 'P0 CRITICAL' },
    { severity: 'P0 CRITICAL' },
    { severity: 'P0 CRITICAL' },
    { severity: 'P0 CRITICAL' },
    { severity: 'P0 CRITICAL' },
  ]);
  assert.equal(catastrophic, 0);
});

test('formatElapsedTimestamp and formatClockMMSS produce deterministic timestamps', () => {
  assert.equal(formatElapsedTimestamp(0), '[00:00.0]');
  assert.equal(formatElapsedTimestamp(65420), '[01:05.4]');
  assert.equal(formatClockMMSS(129), '02:09');
});

test('sanitizePdfWinAnsi normalizes unicode punctuation and escapes PDF string delimiters', () => {
  const input = 'Owner’s “Report” — A → B • C (test\\path)';
  const out = sanitizePdfWinAnsi(input);
  assert.equal(out, "Owner's \"Report\" - A -> B * C \\(test\\\\path\\)");
  assert.ok(/^[\x20-\x7E]+$/.test(out), 'output must be strict printable ASCII');
});

test('buildGeminiLiveTestPdfBytes generates a valid spec-compliant multi-page PDF 1.4 binary', () => {
  const report = createSampleReport(65);
  const bytes = buildGeminiLiveTestPdfBytes(report);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 2000, 'PDF should contain full multi-page binary content');

  const decoded = new TextDecoder('latin1').decode(bytes);
  assert.ok(decoded.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4 header');
  assert.ok(decoded.includes('xref\n'), 'PDF must contain xref table');
  assert.ok(decoded.includes('trailer\n'), 'PDF must contain trailer dictionary');
  assert.ok(decoded.trimEnd().endsWith('%%EOF'), 'PDF must terminate with %%EOF');
  assert.ok(decoded.includes('GEMINI LIVE TEST REPORT'), 'PDF must include report title');
  assert.ok(decoded.includes('UNSUPPORTED_ON_DEVICE'), 'PDF must preserve honest unsupported marker');
  assert.ok(decoded.includes('Page 1 of '), 'PDF must include page 1 footer');
  assert.ok(decoded.includes('Page 2 of '), 'PDF with 65 steps must paginate to page 2+');
  assert.equal(GEMINI_PDF_FILENAME, 'Gemini Live Test Report.pdf');
});

test('formatGeminiReportAsText creates complete Gemini-pasteable markdown report', () => {
  const report = createSampleReport(3);
  const text = formatGeminiReportAsText(report);
  assert.ok(text.includes('# GEMINI LIVE TEST REPORT — Throne of Immortals'));
  assert.ok(text.includes('Health Score: **9.2 / 10.0**'));
  assert.ok(text.includes('UNSUPPORTED_ON_DEVICE'));
  assert.ok(text.includes('Manual checkpoint flag'));
});
