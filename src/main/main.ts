import { app, BrowserWindow, dialog, ipcMain, session, systemPreferences } from 'electron';
import { copyFile, mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import started from 'electron-squirrel-startup';
import type {
  AnalysisRecordingWaveform,
  AudioLibraryItem,
  AudioLibraryRecordResult,
  AudioMode,
  AudioParamsUpdate,
  AudioStartConfig,
  BatchRenderFailure,
  BatchRenderRequest,
  BatchRenderResult,
  BatchRun,
  CompositeRecipe,
  CompositeTechniqueId,
  ImportGroupSource,
  MediaExportRequest,
  MediaExportResult,
  PngExportRequest,
  PngExportResult,
  RawAudioRecording
} from '../shared/audio';
import { COMPOSITE_TECHNIQUES } from '../shared/audio';
import {
  ART_EXPORT_MEDIA,
  ART_EXPORT_PNG,
  COMPOSITE_CANCEL_BATCH,
  COMPOSITE_RENDER_BATCH,
  COMPOSITE_RENDER_ONE,
  AUDIO_GET_ANALYSIS_RECORDING_WAVEFORM,
  AUDIO_GET_LATEST_FEATURES,
  AUDIO_LIBRARY_ADD_EXISTING_TO_IMPORT_GROUP,
  AUDIO_LIBRARY_DELETE,
  AUDIO_LIBRARY_GET_RECORDING_WAVEFORM,
  AUDIO_LIBRARY_IMPORT,
  AUDIO_LIBRARY_IMPORT_FILES,
  AUDIO_LIBRARY_LIST,
  AUDIO_LIBRARY_START_RECORDING,
  AUDIO_LIBRARY_STOP_RECORDING,
  AUDIO_LIST_DEVICES,
  AUDIO_SET_PARAMS,
  AUDIO_SET_MODE,
  AUDIO_START,
  AUDIO_START_ANALYSIS_RECORDING,
  AUDIO_STATUS,
  AUDIO_STOP,
  AUDIO_STOP_ANALYSIS_RECORDING,
  IMPORT_GROUP_CLEAR,
  IMPORT_GROUP_GET,
  IMPORT_GROUP_SET_SOURCES
} from '../shared/ipc';
import { AudioEngineHost } from './nativeAudio';
import type { NativeCompositeRecipeInput, NativeCompositeSourceInput } from './nativeAudio';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

if (started) {
  app.quit();
}

const audioHost = new AudioEngineHost();
let mainWindow: BrowserWindow | null = null;
let statusTimer: NodeJS.Timeout | null = null;
let audioLibrary: AudioLibraryStore | null = null;
let importGroup: ImportGroupSource[] = [];
let cancelRequested = false;
const MIDI_PERMISSIONS = new Set(['midi', 'midiSysex']);

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    title: 'Sample Mangler',
    backgroundColor: '#090b0d',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    await mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }

  statusTimer = setInterval(() => {
    mainWindow?.webContents.send(AUDIO_STATUS, audioHost.getStatus());
  }, 500);
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => MIDI_PERMISSIONS.has(permission));
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(MIDI_PERMISSIONS.has(permission));
  });

  if (process.platform === 'darwin') {
    await systemPreferences.askForMediaAccess('microphone');
  }

  registerAudioIpc();
  registerArtIpc();
  registerCompositeIpc();
  audioLibrary = new AudioLibraryStore();
  await audioLibrary.ready();
  await createWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (statusTimer) {
    clearInterval(statusTimer);
  }
  audioHost.stop();

  if (process.platform !== 'darwin') {
    app.quit();
  }
});

function registerAudioIpc() {
  ipcMain.handle(AUDIO_LIST_DEVICES, () => audioHost.listDevices());

  ipcMain.handle(AUDIO_START, (_event, config: AudioStartConfig) => {
    audioHost.start(config);
    mainWindow?.webContents.send(AUDIO_STATUS, audioHost.getStatus());
  });

  ipcMain.handle(AUDIO_STOP, () => {
    audioHost.stop();
    mainWindow?.webContents.send(AUDIO_STATUS, audioHost.getStatus());
  });

  ipcMain.handle(AUDIO_SET_MODE, (_event, mode: AudioMode) => {
    audioHost.setMode(mode);
    mainWindow?.webContents.send(AUDIO_STATUS, audioHost.getStatus());
  });

  ipcMain.handle(AUDIO_SET_PARAMS, (_event, params: AudioParamsUpdate) => {
    audioHost.setParams(params);
  });

  ipcMain.handle(AUDIO_GET_LATEST_FEATURES, () => audioHost.getLatestFeatures());

  ipcMain.handle(AUDIO_START_ANALYSIS_RECORDING, (_event, config: AudioStartConfig) => {
    audioHost.startAnalysisRecording(config);
  });

  ipcMain.handle(AUDIO_GET_ANALYSIS_RECORDING_WAVEFORM, (): AnalysisRecordingWaveform => audioHost.getAnalysisRecordingWaveform());

  ipcMain.handle(AUDIO_STOP_ANALYSIS_RECORDING, (): RawAudioRecording => audioHost.stopAnalysisRecording());

  ipcMain.handle(AUDIO_LIBRARY_LIST, async (): Promise<AudioLibraryItem[]> => {
    return getAudioLibrary().list();
  });

  ipcMain.handle(AUDIO_LIBRARY_IMPORT, async (): Promise<AudioLibraryItem[]> => {
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, {
          title: 'Import audio to Source Library',
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Audio files', extensions: ['mp3', 'wav', 'aif', 'aiff'] }]
        })
      : await dialog.showOpenDialog({
          title: 'Import audio to Source Library',
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Audio files', extensions: ['mp3', 'wav', 'aif', 'aiff'] }]
        });

    if (result.canceled || result.filePaths.length === 0) {
      return getAudioLibrary().list();
    }

    return getAudioLibrary().importFiles(result.filePaths);
  });

  ipcMain.handle(AUDIO_LIBRARY_IMPORT_FILES, async (_event, filePaths: string[]): Promise<AudioLibraryItem[]> => {
    return getAudioLibrary().importFiles(Array.isArray(filePaths) ? filePaths : []);
  });

  ipcMain.handle(AUDIO_LIBRARY_ADD_EXISTING_TO_IMPORT_GROUP, async (_event, itemIds: string[]): Promise<ImportGroupSource[]> => {
    return addExistingItemsToImportGroup(Array.isArray(itemIds) ? itemIds : []);
  });

  ipcMain.handle(AUDIO_LIBRARY_DELETE, async (_event, id: string): Promise<void> => {
    await getAudioLibrary().delete(id);
  });

  ipcMain.handle(AUDIO_LIBRARY_START_RECORDING, (_event, config: AudioStartConfig) => {
    audioHost.startLibraryRecording({ ...config, mode: 'live', deviceId: undefined });
  });

  ipcMain.handle(AUDIO_LIBRARY_GET_RECORDING_WAVEFORM, (): AnalysisRecordingWaveform => audioHost.getLibraryRecordingWaveform());

  ipcMain.handle(AUDIO_LIBRARY_STOP_RECORDING, async (_event, name: string): Promise<AudioLibraryRecordResult> => {
    const recording = audioHost.stopLibraryRecording();
    const item = await getAudioLibrary().addRecording(name, recording);
    return { item, recording };
  });
}

function registerCompositeIpc() {
  ipcMain.handle(IMPORT_GROUP_GET, async (): Promise<ImportGroupSource[]> => normalizeImportGroup(importGroup));

  ipcMain.handle(IMPORT_GROUP_SET_SOURCES, async (_event, sources: ImportGroupSource[]): Promise<ImportGroupSource[]> => {
    importGroup = normalizeImportGroup(Array.isArray(sources) ? sources : []);
    return importGroup.map((source) => ({ ...source }));
  });

  ipcMain.handle(IMPORT_GROUP_CLEAR, async (): Promise<ImportGroupSource[]> => {
    importGroup = [];
    return [];
  });

  ipcMain.handle(COMPOSITE_RENDER_ONE, async (_event, request: BatchRenderRequest): Promise<BatchRenderResult> => {
    return renderCompositeBatch({ ...request, outputCount: 1 });
  });

  ipcMain.handle(COMPOSITE_RENDER_BATCH, async (_event, request: BatchRenderRequest): Promise<BatchRenderResult> => {
    return renderCompositeBatch(request);
  });

  ipcMain.handle(COMPOSITE_CANCEL_BATCH, async (): Promise<void> => {
    cancelRequested = true;
  });
}

function registerArtIpc() {
  ipcMain.handle(ART_EXPORT_PNG, async (_event, request: PngExportRequest): Promise<PngExportResult> => {
    const buffer = pngDataUrlToBuffer(request.dataUrl);
    const defaultPath = ensurePngExtension(request.suggestedName || `sample-mangler-${Date.now()}.png`);
    const options = {
      title: 'Export generated art',
      defaultPath,
      filters: [{ name: 'PNG image', extensions: ['png'] }]
    };
    const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    const filePath = ensurePngExtension(result.filePath);
    await writeFile(filePath, buffer);
    return { canceled: false, filePath };
  });

  ipcMain.handle(ART_EXPORT_MEDIA, async (_event, request: MediaExportRequest): Promise<MediaExportResult> => {
    const buffer = dataUrlToBuffer(request.dataUrl, request.mimeType);
    const defaultPath = ensureExtension(request.suggestedName || `sample-mangler-${Date.now()}.${request.extension}`, request.extension);
    const options = {
      title: request.extension === 'webm' ? 'Export performance recording' : 'Export generated art',
      defaultPath,
      filters: [{ name: request.extension === 'webm' ? 'WebM video' : 'PNG image', extensions: [request.extension] }]
    };
    const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    const filePath = ensureExtension(result.filePath, request.extension);
    await writeFile(filePath, buffer);
    return { canceled: false, filePath };
  });
}

function pngDataUrlToBuffer(dataUrl: string): Buffer {
  return dataUrlToBuffer(dataUrl, 'image/png');
}

function dataUrlToBuffer(dataUrl: string, mimeType: string): Buffer {
  const prefix = `data:${mimeType};base64,`;
  if (!dataUrl.startsWith(prefix)) {
    throw new Error(`Expected ${mimeType} data URL.`);
  }
  return Buffer.from(dataUrl.slice(prefix.length), 'base64');
}

function ensurePngExtension(filePath: string): string {
  return ensureExtension(filePath, 'png');
}

function ensureExtension(filePath: string, extension: string): string {
  return path.extname(filePath).toLowerCase() === `.${extension}` ? filePath : `${filePath}.${extension}`;
}

function getAudioLibrary(): AudioLibraryStore {
  if (!audioLibrary) {
    audioLibrary = new AudioLibraryStore();
  }
  return audioLibrary;
}

async function addExistingItemsToImportGroup(itemIds: string[]): Promise<ImportGroupSource[]> {
  const library = getAudioLibrary();
  const items = await library.list();
  const byId = new Map(items.map((item) => [item.id, item]));
  const next = [...importGroup];
  for (const itemId of itemIds) {
    const item = byId.get(itemId);
    if (!item || next.some((source) => source.itemId === itemId)) {
      continue;
    }
    next.push({
      id: randomUUID(),
      itemId,
      name: item.name,
      gain: 1,
      muted: false,
      order: next.length
    });
  }
  importGroup = normalizeImportGroup(next);
  return importGroup.map((source) => ({ ...source }));
}

function normalizeImportGroup(sources: ImportGroupSource[]): ImportGroupSource[] {
  return sources
    .map((source, index) => ({
      id: source.id || randomUUID(),
      itemId: String(source.itemId ?? ''),
      name: sanitizeLibraryName(source.name) || `Source ${index + 1}`,
      gain: clamp(Number(source.gain) || 1, 0, 2),
      muted: Boolean(source.muted),
      order: Number.isFinite(source.order) ? Number(source.order) : index
    }))
    .filter((source) => source.itemId)
    .sort((a, b) => a.order - b.order)
    .map((source, index) => ({ ...source, order: index }));
}

async function renderCompositeBatch(request: BatchRenderRequest): Promise<BatchRenderResult> {
  const library = getAudioLibrary();
  const startedAt = Date.now();
  cancelRequested = false;
  const sources = normalizeImportGroup(importGroup);
  const items = await library.list();
  const itemById = new Map(items.map((item) => [item.id, item]));
  const activeSources = sources.filter((source) => !source.muted && itemById.has(source.itemId));
  if (activeSources.length === 0) {
    throw new Error('Add at least one unmuted source to the import group before rendering.');
  }

  const outputCount = Math.max(1, Math.min(64, Math.round(Number(request.outputCount) || 16)));
  const techniqueIds = normalizeTechniqueIds(request.techniqueIds);
  const seed = normalizeSeed(request.seed);
  const normalization = request.normalization === 'none' ? 'none' : 'peak';
  const batchRun: BatchRun = {
    id: randomUUID(),
    sourceIds: activeSources.map((source) => source.itemId),
    selectedTechniqueIds: techniqueIds,
    outputCount,
    seed,
    status: 'running',
    createdAt: Date.now()
  };
  const recipes = generateCompositeRecipes(activeSources, techniqueIds, outputCount, seed, normalization);
  const nativeRecipes: NativeCompositeRecipeInput[] = recipes.map((recipe, index) => ({
    index,
    name: recipe.name,
    techniqueId: recipe.techniqueId,
    sourceIndices: recipe.sourceSlots.map((slot) => activeSources.findIndex((source) => source.itemId === slot.itemId)).filter((index) => index >= 0),
    seed: recipe.seed,
    normalization: recipe.normalization,
    outputPath: path.join(library.compositesDir, `${recipe.id}.wav`)
  }));
  const nativeSources: NativeCompositeSourceInput[] = activeSources.map((source) => {
    const item = itemById.get(source.itemId);
    if (!item) {
      throw new Error(`Missing source library item ${source.itemId}`);
    }
    return {
      id: item.id,
      filePath: getStoredPath(item, library),
      gain: source.gain,
      muted: source.muted
    };
  });

  if (cancelRequested) {
    batchRun.status = 'canceled';
    return { batchRun, generatedItems: [], failures: [], elapsedMs: Date.now() - startedAt };
  }

  const nativeResult = audioHost.renderCompositeBatch({
    sources: nativeSources,
    recipes: nativeRecipes,
    sampleRate: 48_000
  });
  const generatedItems: AudioLibraryItem[] = [];
  for (const output of nativeResult.outputs) {
    const recipe = recipes[output.index];
    if (!recipe) {
      continue;
    }
    const filePath = output.outputPath;
    const info = await stat(filePath);
    const item: AudioLibraryItem = {
      id: randomUUID(),
      kind: 'composite',
      name: recipe.name,
      fileName: path.basename(filePath),
      extension: 'wav',
      fileUrl: pathToFileURL(filePath).toString(),
      storedPath: filePath,
      sizeBytes: info.size,
      createdAt: Date.now(),
      durationMs: Math.round(output.durationMs),
      sampleRate: output.sampleRate,
      channels: output.channels,
      source: 'composite',
      parents: recipe.sourceItemIds,
      recipe
    };
    generatedItems.push(await library.addComposite(item));
  }

  const failures: BatchRenderFailure[] = nativeResult.failures.map((failure) => ({
    index: failure.index,
    recipeName: failure.recipeName,
    message: failure.message
  }));
  batchRun.status = cancelRequested ? 'canceled' : failures.length > 0 && generatedItems.length === 0 ? 'failed' : 'completed';
  return {
    batchRun,
    generatedItems,
    failures,
    elapsedMs: Math.round(nativeResult.elapsedMs || Date.now() - startedAt)
  };
}

function normalizeTechniqueIds(values: CompositeTechniqueId[] | undefined): CompositeTechniqueId[] {
  const selected = (Array.isArray(values) ? values : [])
    .filter((value): value is CompositeTechniqueId => COMPOSITE_TECHNIQUES.includes(value));
  return selected.length > 0 ? selected : [...COMPOSITE_TECHNIQUES];
}

function normalizeSeed(value: unknown): number {
  const seed = Math.round(Number(value));
  return Number.isFinite(seed) ? Math.max(1, seed) : 42;
}

function generateCompositeRecipes(
  sources: ImportGroupSource[],
  techniqueIds: CompositeTechniqueId[],
  outputCount: number,
  seed: number,
  normalization: 'peak' | 'none'
): CompositeRecipe[] {
  const recipes: CompositeRecipe[] = [];
  for (let index = 0; index < outputCount; index += 1) {
    const techniqueId = techniqueIds[index % techniqueIds.length];
    const rotation = (seed + index) % sources.length;
    const ordered = rotateSources(sources, rotation);
    const slots = ordered.map((source, slotIndex) => ({
      itemId: source.itemId,
      gain: clamp(source.gain * (0.86 + ((seed + index + slotIndex) % 5) * 0.07), 0, 2),
      muted: source.muted,
      order: slotIndex
    }));
    recipes.push({
      id: randomUUID(),
      name: `${techniqueLabel(techniqueId)} ${String(index + 1).padStart(2, '0')}`,
      techniqueId,
      sourceItemIds: ordered.map((source) => source.itemId),
      sourceSlots: slots,
      seed: seed + index * 97,
      normalization,
      parameters: {
        batchIndex: index,
        rotation,
        outputCount
      }
    });
  }
  return recipes;
}

function rotateSources(sources: ImportGroupSource[], rotation: number): ImportGroupSource[] {
  if (sources.length === 0) {
    return [];
  }
  const offset = rotation % sources.length;
  return [...sources.slice(offset), ...sources.slice(0, offset)];
}

function techniqueLabel(techniqueId: CompositeTechniqueId): string {
  return techniqueId
    .split('_')
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join(' ');
}

type SQLiteStatement = {
  run: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => unknown[];
  get: (...params: unknown[]) => unknown;
};

type SQLiteDatabase = {
  exec: (sql: string) => void;
  prepare: (sql: string) => SQLiteStatement;
};

class AudioLibraryStore {
  readonly dir = path.join(app.getPath('userData'), 'audio-lab');
  readonly originalsDir = path.join(this.dir, 'originals');
  readonly compositesDir = path.join(this.dir, 'composites');
  private readonly manifestPath = path.join(this.dir, 'library.json');
  private readonly sqlitePath = path.join(this.dir, 'library.sqlite');
  private db: SQLiteDatabase | null = null;
  private items: AudioLibraryItem[] = [];
  private readyPromise: Promise<void>;

  constructor() {
    this.readyPromise = this.load();
  }

  async ready(): Promise<void> {
    await this.readyPromise;
  }

  async list(): Promise<AudioLibraryItem[]> {
    await this.ready();
    return this.items.map((item) => ({ ...item }));
  }

  async importFiles(filePaths: string[]): Promise<AudioLibraryItem[]> {
    await this.ready();
    for (const filePath of filePaths) {
      const extension = normalizeAudioExtension(path.extname(filePath));
      if (!extension) {
        continue;
      }
      const id = randomUUID();
      const fileName = `${id}.${extension}`;
      const destination = path.join(this.originalsDir, fileName);
      await copyFile(filePath, destination);
      const info = await stat(destination);
      this.items.unshift({
        id,
        kind: 'source',
        name: path.basename(filePath, path.extname(filePath)),
        fileName,
        extension,
        fileUrl: pathToFileURL(destination).toString(),
        storedPath: destination,
        sizeBytes: info.size,
        createdAt: Date.now(),
        source: 'import'
      });
    }
    await this.save();
    return this.list();
  }

  async addRecording(name: string, recording: RawAudioRecording): Promise<AudioLibraryItem> {
    await this.ready();
    const id = randomUUID();
    const fileName = `${id}.wav`;
    const filePath = path.join(this.originalsDir, fileName);
    await writeFile(filePath, encodePcmWav(recording.samples, recording.sampleRate));
    const info = await stat(filePath);
    const item: AudioLibraryItem = {
      id,
      kind: 'source',
      name: sanitizeLibraryName(name) || `Input recording ${new Date().toLocaleString()}`,
      fileName,
      extension: 'wav',
      fileUrl: pathToFileURL(filePath).toString(),
      storedPath: filePath,
      sizeBytes: info.size,
      createdAt: Date.now(),
      durationMs: Math.round((recording.samples.length / recording.sampleRate) * 1000),
      sampleRate: recording.sampleRate,
      channels: 1,
      source: 'recording'
    };
    this.items.unshift(item);
    await this.save();
    return { ...item };
  }

  async addComposite(item: AudioLibraryItem): Promise<AudioLibraryItem> {
    await this.ready();
    this.items.unshift(item);
    await this.save();
    return { ...item };
  }

  async get(id: string): Promise<AudioLibraryItem | null> {
    await this.ready();
    const item = this.items.find((candidate) => candidate.id === id);
    return item ? { ...item } : null;
  }

  async delete(id: string): Promise<void> {
    await this.ready();
    const item = this.items.find((candidate) => candidate.id === id);
    this.items = this.items.filter((candidate) => candidate.id !== id);
    importGroup = importGroup.filter((source) => source.itemId !== id);
    if (item) {
      await unlink(getStoredPath(item, this)).catch(() => undefined);
    }
    await this.save();
  }

  private async load(): Promise<void> {
    await mkdir(this.originalsDir, { recursive: true });
    await mkdir(this.compositesDir, { recursive: true });
    this.db = this.openSqlite();
    this.db?.exec(`
      CREATE TABLE IF NOT EXISTS library_items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        file_name TEXT NOT NULL,
        extension TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        file_url TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        duration_ms REAL,
        sample_rate INTEGER,
        channels INTEGER,
        source TEXT NOT NULL,
        parents_json TEXT,
        recipe_json TEXT
      )
    `);
    const sqliteItems = this.readSqliteItems();
    if (sqliteItems.length > 0) {
      this.items = sqliteItems;
      await this.saveJson();
      return;
    }
    try {
      const raw = JSON.parse(await readFile(this.manifestPath, 'utf8')) as unknown;
      this.items = Array.isArray(raw) ? raw.map((item) => normalizeLibraryItem(item, this)).filter((item): item is AudioLibraryItem => Boolean(item)) : [];
      await this.writeSqliteItems();
    } catch {
      this.items = [];
      await this.save();
    }
  }

  private async save(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await this.writeSqliteItems();
    await this.saveJson();
  }

  private async saveJson(): Promise<void> {
    await writeFile(this.manifestPath, JSON.stringify(this.items, null, 2));
  }

  private openSqlite(): SQLiteDatabase | null {
    try {
      const loaded = eval('require')('node:sqlite') as { DatabaseSync: new (filePath: string) => SQLiteDatabase };
      return new loaded.DatabaseSync(this.sqlitePath);
    } catch {
      return null;
    }
  }

  private readSqliteItems(): AudioLibraryItem[] {
    if (!this.db) {
      return [];
    }
    const rows = this.db.prepare('SELECT * FROM library_items ORDER BY created_at DESC').all();
    return rows
      .map((row) => normalizeLibraryItem(sqliteRowToLibraryItem(row), this))
      .filter((item): item is AudioLibraryItem => Boolean(item));
  }

  private async writeSqliteItems(): Promise<void> {
    if (!this.db) {
      return;
    }
    this.db.exec('DELETE FROM library_items');
    const insert = this.db.prepare(`
      INSERT INTO library_items (
        id, kind, name, file_name, extension, stored_path, file_url, size_bytes, created_at,
        duration_ms, sample_rate, channels, source, parents_json, recipe_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of this.items) {
      insert.run(
        item.id,
        item.kind,
        item.name,
        item.fileName,
        item.extension,
        getStoredPath(item, this),
        pathToFileURL(getStoredPath(item, this)).toString(),
        item.sizeBytes,
        item.createdAt,
        item.durationMs ?? null,
        item.sampleRate ?? null,
        item.channels ?? null,
        item.source,
        JSON.stringify(item.parents ?? []),
        item.recipe ? JSON.stringify(item.recipe) : null
      );
    }
  }
}

function sqliteRowToLibraryItem(row: unknown): Partial<AudioLibraryItem> {
  const value = row as Record<string, unknown>;
  return {
    id: String(value.id ?? ''),
    kind: value.kind === 'composite' ? 'composite' : 'source',
    name: String(value.name ?? ''),
    fileName: String(value.file_name ?? ''),
    extension: normalizeAudioExtension(String(value.extension ?? '')) ?? 'wav',
    storedPath: String(value.stored_path ?? ''),
    fileUrl: String(value.file_url ?? ''),
    sizeBytes: Number(value.size_bytes ?? 0),
    createdAt: Number(value.created_at ?? Date.now()),
    durationMs: value.duration_ms == null ? undefined : Number(value.duration_ms),
    sampleRate: value.sample_rate == null ? undefined : Number(value.sample_rate),
    channels: value.channels == null ? undefined : Number(value.channels),
    source: value.source === 'composite' ? 'composite' : value.source === 'recording' ? 'recording' : 'import',
    parents: parseJsonArray(value.parents_json),
    recipe: parseJsonObject(value.recipe_json) as CompositeRecipe | undefined
  };
}

function parseJsonArray(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : undefined;
  } catch {
    return undefined;
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeLibraryItem(value: unknown, store: AudioLibraryStore): AudioLibraryItem | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const item = value as Partial<AudioLibraryItem>;
  const extension = normalizeAudioExtension(item.extension ?? path.extname(item.fileName ?? ''));
  if (!item.id || !item.fileName || !extension) {
    return null;
  }
  const kind = item.kind === 'composite' || item.source === 'composite' ? 'composite' : 'source';
  const storedPath = item.storedPath || path.join(kind === 'composite' ? store.compositesDir : store.originalsDir, String(item.fileName));
  return {
    id: String(item.id),
    kind,
    name: sanitizeLibraryName(item.name) || path.basename(item.fileName, path.extname(item.fileName)),
    fileName: String(item.fileName),
    extension,
    fileUrl: pathToFileURL(storedPath).toString(),
    storedPath,
    sizeBytes: Math.max(0, Number(item.sizeBytes) || 0),
    createdAt: Number(item.createdAt) || Date.now(),
    durationMs: Number.isFinite(item.durationMs) ? Number(item.durationMs) : undefined,
    sampleRate: Number.isFinite(item.sampleRate) ? Number(item.sampleRate) : undefined,
    channels: Number.isFinite(item.channels) ? Number(item.channels) : undefined,
    source: kind === 'composite' ? 'composite' : item.source === 'recording' ? 'recording' : 'import',
    parents: Array.isArray(item.parents) ? item.parents.map(String) : undefined,
    recipe: item.recipe
  };
}

function getStoredPath(item: AudioLibraryItem, store: AudioLibraryStore): string {
  return item.storedPath || path.join(item.kind === 'composite' ? store.compositesDir : store.originalsDir, item.fileName);
}

function normalizeAudioExtension(extension: string | undefined): AudioLibraryItem['extension'] | null {
  const value = (extension ?? '').replace(/^\./, '').toLowerCase();
  return value === 'mp3' || value === 'wav' || value === 'aif' || value === 'aiff' ? value : null;
}

function sanitizeLibraryName(name: unknown): string {
  return String(name ?? '').trim().replace(/[/:\\]/g, '-').slice(0, 80);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function encodePcmWav(samples: number[], sampleRate: number): Buffer {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(bytesPerSample * 8, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, Number(samples[index]) || 0));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + index * bytesPerSample);
  }
  return buffer;
}
