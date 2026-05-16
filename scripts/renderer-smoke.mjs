import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const server = spawn(
  'npx',
  ['vite', '--config', 'vite.renderer.config.ts', '--host', '127.0.0.1', '--port', '5174'],
  { stdio: ['ignore', 'pipe', 'pipe'] }
);

const logs = [];
server.stdout.on('data', (data) => logs.push(data.toString()));
server.stderr.on('data', (data) => logs.push(data.toString()));

const libraryItems = [
  {
    id: 'source-a',
    kind: 'source',
    name: 'Source A',
    fileName: 'source-a.wav',
    extension: 'wav',
    fileUrl: 'file:///tmp/source-a.wav',
    storedPath: '/tmp/source-a.wav',
    sizeBytes: 48000,
    createdAt: Date.now(),
    durationMs: 1000,
    sampleRate: 48000,
    channels: 2,
    source: 'import'
  },
  {
    id: 'source-b',
    kind: 'source',
    name: 'Source B',
    fileName: 'source-b.mp3',
    extension: 'mp3',
    fileUrl: 'file:///tmp/source-b.mp3',
    storedPath: '/tmp/source-b.mp3',
    sizeBytes: 24000,
    createdAt: Date.now(),
    durationMs: 1200,
    sampleRate: 48000,
    channels: 2,
    source: 'import'
  }
];
let importGroup = [];

try {
  await waitForServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__compositeSmoke = {
      libraryItems: [
        {
          id: 'source-a',
          kind: 'source',
          name: 'Source A',
          fileName: 'source-a.wav',
          extension: 'wav',
          fileUrl: 'file:///tmp/source-a.wav',
          storedPath: '/tmp/source-a.wav',
          sizeBytes: 48000,
          createdAt: Date.now(),
          durationMs: 1000,
          sampleRate: 48000,
          channels: 2,
          source: 'import'
        },
        {
          id: 'source-b',
          kind: 'source',
          name: 'Source B',
          fileName: 'source-b.mp3',
          extension: 'mp3',
          fileUrl: 'file:///tmp/source-b.mp3',
          storedPath: '/tmp/source-b.mp3',
          sizeBytes: 24000,
          createdAt: Date.now(),
          durationMs: 1200,
          sampleRate: 48000,
          channels: 2,
          source: 'import'
        }
      ],
      importGroup: []
    };
    window.sampleMangler = {
      audio: {
        listDevices: async () => [],
        start: async () => undefined,
        stop: async () => undefined,
        setMode: async () => undefined,
        setParams: async () => undefined,
        startAnalysisRecording: async () => undefined,
        getAnalysisRecordingWaveform: async () => ({ durationMs: 0, totalSamples: 0, waveform: [] }),
        stopAnalysisRecording: async () => ({ sampleRate: 48000, samples: [] }),
        getLatestFeatures: async () => ({
          t: 0,
          rms: 0,
          peak: 0,
          low: 0,
          mid: 0,
          high: 0,
          spectralCentroid: 0,
          pitchHz: null,
          pitchConfidence: 0,
          noteName: null,
          noteStability: 0,
          onset: 0,
          gate: false,
          clipping: false,
          chroma: Array.from({ length: 12 }, () => 0),
          spectralFlux: 0,
          spectralRolloff: 0,
          spectralFlatness: 0,
          zeroCrossingRate: 0,
          brightness: 0,
          noisiness: 0,
          attack: 0,
          decay: 0,
          bendCents: 0,
          vibratoDepth: 0,
          vibratoRate: 0,
          harmonicDensity: 0,
          chordRoot: null,
          chordQuality: null,
          chordName: null,
          chordConfidence: 0,
          logSpectrum: Array.from({ length: 36 }, () => 0),
          spectralContrast: 0,
          harmonicRatio: 0,
          pickNoise: 0,
          muteAmount: 0,
          guitarTechnique: 'idle',
          guitarTechniqueConfidence: 0,
          stringNumber: null,
          fretNumber: null,
          voicing: [],
          guitarEvents: []
        }),
        onStatus: () => () => undefined
      },
      library: {
        list: async () => window.__compositeSmoke.libraryItems,
        import: async () => window.__compositeSmoke.libraryItems,
        importFiles: async () => window.__compositeSmoke.libraryItems,
        importDroppedFiles: async () => window.__compositeSmoke.libraryItems,
        addExistingToImportGroup: async (itemIds) => {
          const existingIds = new Set(window.__compositeSmoke.importGroup.map((source) => source.itemId));
          itemIds.forEach((itemId) => {
            const item = window.__compositeSmoke.libraryItems.find((candidate) => candidate.id === itemId);
            if (item && !existingIds.has(itemId)) {
              window.__compositeSmoke.importGroup.push({
                id: `group-${itemId}`,
                itemId,
                name: item.name,
                gain: 1,
                muted: false,
                order: window.__compositeSmoke.importGroup.length
              });
            }
          });
          return window.__compositeSmoke.importGroup;
        },
        delete: async () => undefined,
        startRecording: async () => undefined,
        getRecordingWaveform: async () => ({ durationMs: 0, totalSamples: 0, waveform: [] }),
        stopRecording: async () => ({ item: window.__compositeSmoke.libraryItems[0], recording: { sampleRate: 48000, samples: [] } })
      },
      importGroup: {
        get: async () => window.__compositeSmoke.importGroup,
        setSources: async (sources) => {
          window.__compositeSmoke.importGroup = sources.map((source, order) => ({ ...source, order }));
          return window.__compositeSmoke.importGroup;
        },
        clear: async () => {
          window.__compositeSmoke.importGroup = [];
          return [];
        }
      },
      composite: {
        renderOne: async (request) => window.sampleMangler.composite.renderBatch({ ...request, outputCount: 1 }),
        renderBatch: async (request) => {
          const generated = Array.from({ length: request.outputCount }, (_, index) => ({
            id: `composite-${index}`,
            kind: 'composite',
            name: `Composite ${index + 1}`,
            fileName: `composite-${index + 1}.wav`,
            extension: 'wav',
            fileUrl: `file:///tmp/composite-${index + 1}.wav`,
            storedPath: `/tmp/composite-${index + 1}.wav`,
            sizeBytes: 96000,
            createdAt: Date.now(),
            durationMs: 1000,
            sampleRate: 48000,
            channels: 2,
            source: 'composite',
            parents: window.__compositeSmoke.importGroup.map((source) => source.itemId),
            recipe: {
              id: `recipe-${index}`,
              name: `Composite ${index + 1}`,
              techniqueId: request.techniqueIds[index % request.techniqueIds.length],
              sourceItemIds: window.__compositeSmoke.importGroup.map((source) => source.itemId),
              sourceSlots: window.__compositeSmoke.importGroup.map((source, order) => ({
                itemId: source.itemId,
                gain: source.gain,
                muted: source.muted,
                order
              })),
              seed: request.seed + index,
              normalization: request.normalization,
              parameters: { batchIndex: index }
            }
          }));
          window.__compositeSmoke.libraryItems = [...generated, ...window.__compositeSmoke.libraryItems];
          return {
            batchRun: {
              id: 'batch-1',
              sourceIds: window.__compositeSmoke.importGroup.map((source) => source.itemId),
              selectedTechniqueIds: request.techniqueIds,
              outputCount: request.outputCount,
              seed: request.seed,
              status: 'completed',
              createdAt: Date.now()
            },
            generatedItems: generated,
            failures: [],
            elapsedMs: 12
          };
        },
        cancelBatch: async () => undefined
      },
      art: {
        exportPng: async () => ({ canceled: false }),
        exportMedia: async () => ({ canceled: false })
      }
    };
  });
  await page.goto('http://127.0.0.1:5174', { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Source Library' }).waitFor();
  const importButtonCount = await page.getByRole('button', { name: 'Import Files' }).count();
  const addButtonCount = await page.getByRole('button', { name: 'Add' }).count();
  await page.getByRole('button', { name: 'Add' }).first().click();
  await page.getByRole('button', { name: 'Add' }).nth(1).click();
  await page.getByText('1. Source A').waitFor();
  await page.getByText('2. Source B').waitFor();
  const techniqueCount = await page.locator('.technique-toggle').count();
  const batchButtonCount = await page.getByRole('button', { name: 'Batch Render 16' }).count();
  await page.getByRole('button', { name: 'Batch Render 16' }).click();
  await page.getByText('Rendered 16 composites with 0 failures.').waitFor();
  const compositeTextCount = await page.getByText('Composite 16').count();
  const rerunButtonCount = await page.getByRole('button', { name: 'Rerun Recipe' }).count();
  await browser.close();

  if (errors.length > 0) {
    throw new Error(`Renderer console errors:\n${errors.join('\n')}`);
  }
  if (importButtonCount !== 1 || addButtonCount < 2 || techniqueCount !== 6 || batchButtonCount !== 1) {
    throw new Error(
      `Unexpected MVP controls: import=${importButtonCount} add=${addButtonCount} techniques=${techniqueCount} batch=${batchButtonCount}`
    );
  }
  if (compositeTextCount < 1 || rerunButtonCount < 16) {
    throw new Error(`Composite outputs missing: text=${compositeTextCount} rerun=${rerunButtonCount}`);
  }

  console.log(JSON.stringify({ importButtonCount, addButtonCount, techniqueCount, batchButtonCount, compositeTextCount, rerunButtonCount }, null, 2));
} finally {
  server.kill('SIGTERM');
}

async function waitForServer() {
  const started = Date.now();
  while (Date.now() - started < 20_000) {
    try {
      const response = await fetch('http://127.0.0.1:5174');
      if (response.ok) {
        return;
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`Vite renderer server did not start.\n${logs.join('\n')}`);
}
