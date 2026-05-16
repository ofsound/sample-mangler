import { useEffect, useMemo, useState } from 'react';
import type {
  AudioLibraryItem,
  BatchRenderResult,
  CompositeNormalizationMode,
  CompositeTechniqueId,
  ImportGroupSource
} from '../shared/audio';
import { COMPOSITE_TECHNIQUE_LABELS, COMPOSITE_TECHNIQUES } from '../shared/audio';
import { getCompositeClient, getImportGroupClient, getLibraryClient } from './audioClient';

const DEFAULT_OUTPUT_COUNT = 16;
const DEFAULT_SEED = 42;

export function App() {
  const library = useMemo(() => getLibraryClient(), []);
  const importGroupClient = useMemo(() => getImportGroupClient(), []);
  const composite = useMemo(() => getCompositeClient(), []);
  const [items, setItems] = useState<AudioLibraryItem[]>([]);
  const [importGroup, setImportGroup] = useState<ImportGroupSource[]>([]);
  const [selectedTechniques, setSelectedTechniques] = useState<CompositeTechniqueId[]>([...COMPOSITE_TECHNIQUES]);
  const [outputCount, setOutputCount] = useState(DEFAULT_OUTPUT_COUNT);
  const [seed, setSeed] = useState(DEFAULT_SEED);
  const [normalization, setNormalization] = useState<CompositeNormalizationMode>('peak');
  const [filter, setFilter] = useState<'all' | 'source' | 'composite'>('all');
  const [status, setStatus] = useState('Source Library ready.');
  const [rendering, setRendering] = useState(false);
  const [lastResult, setLastResult] = useState<BatchRenderResult | null>(null);

  useEffect(() => {
    void refreshAll();
  }, []);

  const filteredItems = items.filter((item) => filter === 'all' || item.kind === filter);
  const sourceCount = items.filter((item) => item.kind === 'source').length;
  const compositeCount = items.filter((item) => item.kind === 'composite').length;

  async function refreshAll() {
    const [nextItems, nextGroup] = await Promise.all([
      library.list().catch(() => []),
      importGroupClient.get().catch(() => [])
    ]);
    setItems(nextItems);
    setImportGroup(nextGroup);
  }

  async function importFromDialog() {
    try {
      setStatus('Importing audio files...');
      const nextItems = await library.import();
      setItems(nextItems);
      setStatus(`${nextItems.length} library item${nextItems.length === 1 ? '' : 's'} available.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to import audio files.');
    }
  }

  async function importDroppedFiles(files: FileList) {
    try {
      setStatus(`Importing ${files.length} dropped file${files.length === 1 ? '' : 's'}...`);
      const nextItems = await library.importDroppedFiles(Array.from(files));
      setItems(nextItems);
      setStatus('Dropped files imported into Source Library.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to import dropped files.');
    }
  }

  async function addToImportGroup(item: AudioLibraryItem) {
    try {
      const nextGroup = await library.addExistingToImportGroup([item.id]);
      setImportGroup(nextGroup);
      setStatus(`${item.name} added to Import Group.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to add item to Import Group.');
    }
  }

  async function updateImportGroup(nextGroup: ImportGroupSource[]) {
    const saved = await importGroupClient.setSources(nextGroup);
    setImportGroup(saved);
  }

  async function removeFromImportGroup(id: string) {
    await updateImportGroup(importGroup.filter((source) => source.id !== id));
  }

  async function moveImportGroupItem(id: string, direction: -1 | 1) {
    const index = importGroup.findIndex((source) => source.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= importGroup.length) {
      return;
    }
    const next = [...importGroup];
    const [source] = next.splice(index, 1);
    next.splice(target, 0, source);
    await updateImportGroup(next.map((item, order) => ({ ...item, order })));
  }

  async function updateSource(id: string, update: Partial<ImportGroupSource>) {
    await updateImportGroup(importGroup.map((source) => (source.id === id ? { ...source, ...update } : source)));
  }

  async function clearImportGroup() {
    const cleared = await importGroupClient.clear();
    setImportGroup(cleared);
    setStatus('Import Group cleared.');
  }

  async function deleteItem(item: AudioLibraryItem) {
    try {
      await library.delete(item.id);
      await refreshAll();
      setStatus(`${item.name} deleted.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to delete library item.');
    }
  }

  async function renderBatch(count = outputCount) {
    try {
      setRendering(true);
      setStatus(`Rendering ${count} composite file${count === 1 ? '' : 's'}...`);
      const result = count === 1
        ? await composite.renderOne({ outputCount: 1, seed, techniqueIds: selectedTechniques, normalization })
        : await composite.renderBatch({ outputCount: count, seed, techniqueIds: selectedTechniques, normalization });
      setLastResult(result);
      await refreshAll();
      setStatus(
        `Rendered ${result.generatedItems.length} composite${result.generatedItems.length === 1 ? '' : 's'} with ${result.failures.length} failure${result.failures.length === 1 ? '' : 's'}.`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Composite render failed.');
    } finally {
      setRendering(false);
    }
  }

  async function cancelBatch() {
    await composite.cancelBatch();
    setStatus('Cancel requested for the active render.');
  }

  async function rerunRecipe(item: AudioLibraryItem) {
    if (!item.recipe) {
      return;
    }
    const nextGroup = await importGroupClient.setSources(
      item.recipe.sourceSlots.map((slot, order) => {
        const sourceItem = items.find((candidate) => candidate.id === slot.itemId);
        return {
          id: crypto.randomUUID(),
          itemId: slot.itemId,
          name: sourceItem?.name ?? `Source ${order + 1}`,
          gain: slot.gain,
          muted: slot.muted,
          order
        };
      })
    );
    setImportGroup(nextGroup);
    setSelectedTechniques([item.recipe.techniqueId]);
    setSeed(item.recipe.seed);
    setNormalization(item.recipe.normalization);
    setStatus(`Loaded recipe from ${item.name}.`);
  }

  function toggleTechnique(technique: CompositeTechniqueId) {
    setSelectedTechniques((current) => {
      if (current.includes(technique)) {
        const next = current.filter((candidate) => candidate !== technique);
        return next.length > 0 ? next : current;
      }
      return [...current, technique];
    });
  }

  return (
    <main className="composite-app">
      <header className="composite-header">
        <div>
          <p className="eyebrow">Electron Audio Composite Lab</p>
          <h1>Build composite audio files from source permutations.</h1>
        </div>
        <div className="summary-strip" aria-label="Library summary">
          <span>{sourceCount} sources</span>
          <span>{compositeCount} composites</span>
          <span>{importGroup.length} in group</span>
        </div>
      </header>

      <section className="lab-grid">
        <section className="lab-panel source-library">
          <div className="panel-heading">
            <div>
              <h2>Source Library</h2>
              <p>Original imports and generated composites live here.</p>
            </div>
            <button type="button" onClick={importFromDialog}>Import Files</button>
          </div>
          <div className="filter-row">
            {(['all', 'source', 'composite'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={filter === value ? 'active' : ''}
                onClick={() => setFilter(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <div className="library-list">
            {filteredItems.length === 0 ? (
              <p className="empty-state">No library items yet. Import WAV, MP3, AIF, or AIFF files to start.</p>
            ) : (
              filteredItems.map((item) => (
                <article key={item.id} className="library-item">
                  <div>
                    <strong>{item.name}</strong>
                    <span>{item.kind} .{item.extension} {formatDuration(item.durationMs)} {formatSize(item.sizeBytes)}</span>
                    {item.kind === 'composite' && item.recipe ? (
                      <span>{COMPOSITE_TECHNIQUE_LABELS[item.recipe.techniqueId]} seed {item.recipe.seed}</span>
                    ) : null}
                  </div>
                  <div className="item-actions">
                    <button type="button" onClick={() => addToImportGroup(item)}>Add</button>
                    {item.kind === 'composite' && item.recipe ? (
                      <button type="button" onClick={() => rerunRecipe(item)}>Rerun Recipe</button>
                    ) : null}
                    <button type="button" className="danger" onClick={() => deleteItem(item)}>Delete</button>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        <section
          className="lab-panel import-group"
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(event) => {
            event.preventDefault();
            void importDroppedFiles(event.dataTransfer.files);
          }}
        >
          <div className="panel-heading">
            <div>
              <h2>Import Group</h2>
              <p>Drop files here or add existing library items.</p>
            </div>
            <button type="button" onClick={clearImportGroup}>Clear</button>
          </div>
          <div className="drop-zone">
            <strong>Drag and drop audio files</strong>
            <span>Files are copied into managed app storage before rendering.</span>
          </div>
          <div className="group-list">
            {importGroup.length === 0 ? (
              <p className="empty-state">Add at least one source to enable rendering.</p>
            ) : (
              importGroup.map((source, index) => (
                <article key={source.id} className={`group-item ${source.muted ? 'muted' : ''}`}>
                  <div>
                    <strong>{index + 1}. {source.name}</strong>
                    <label>
                      Gain
                      <input
                        type="range"
                        min="0"
                        max="2"
                        step="0.01"
                        value={source.gain}
                        onInput={(event) => void updateSource(source.id, { gain: Number(event.currentTarget.value) })}
                      />
                      <span>{source.gain.toFixed(2)}</span>
                    </label>
                  </div>
                  <div className="item-actions">
                    <button type="button" onClick={() => moveImportGroupItem(source.id, -1)} disabled={index === 0}>Up</button>
                    <button type="button" onClick={() => moveImportGroupItem(source.id, 1)} disabled={index === importGroup.length - 1}>Down</button>
                    <button type="button" onClick={() => void updateSource(source.id, { muted: !source.muted })}>
                      {source.muted ? 'Unmute' : 'Mute'}
                    </button>
                    <button type="button" className="danger" onClick={() => removeFromImportGroup(source.id)}>Remove</button>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        <section className="lab-panel render-queue">
          <div className="panel-heading">
            <div>
              <h2>Render Queue</h2>
              <p>Generate deterministic batches from selected DSP techniques.</p>
            </div>
          </div>
          <div className="settings-grid">
            <label>
              Outputs
              <input type="number" min="1" max="64" value={outputCount} onInput={(event) => setOutputCount(Number(event.currentTarget.value))} />
            </label>
            <label>
              Seed
              <input type="number" min="1" value={seed} onInput={(event) => setSeed(Number(event.currentTarget.value))} />
            </label>
            <label>
              Normalize
              <select value={normalization} onChange={(event) => setNormalization(event.currentTarget.value as CompositeNormalizationMode)}>
                <option value="peak">Peak</option>
                <option value="none">None</option>
              </select>
            </label>
          </div>
          <div className="technique-grid">
            {COMPOSITE_TECHNIQUES.map((technique) => (
              <label key={technique} className="technique-toggle">
                <input
                  type="checkbox"
                  checked={selectedTechniques.includes(technique)}
                  onChange={() => toggleTechnique(technique)}
                />
                <span>{COMPOSITE_TECHNIQUE_LABELS[technique]}</span>
              </label>
            ))}
          </div>
          <div className="render-actions">
            <button type="button" onClick={() => void renderBatch(1)} disabled={rendering || importGroup.length === 0}>Render 1</button>
            <button type="button" onClick={() => void renderBatch()} disabled={rendering || importGroup.length === 0}>Batch Render 16</button>
            <button type="button" onClick={cancelBatch} disabled={!rendering}>Cancel</button>
          </div>
          <div className={`status-line ${rendering ? 'active' : ''}`}>{status}</div>
          {lastResult ? (
            <div className="result-box">
              <strong>Last run: {lastResult.batchRun.status}</strong>
              <span>{lastResult.generatedItems.length} generated in {Math.round(lastResult.elapsedMs)}ms</span>
              {lastResult.failures.map((failure) => (
                <span key={`${failure.index}-${failure.recipeName}`} className="failure">{failure.recipeName}: {failure.message}</span>
              ))}
            </div>
          ) : null}
        </section>
      </section>
    </main>
  );
}

function formatDuration(durationMs: number | undefined): string {
  if (!durationMs) {
    return '';
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatSize(sizeBytes: number): string {
  if (!sizeBytes) {
    return '';
  }
  if (sizeBytes < 1024 * 1024) {
    return `${Math.round(sizeBytes / 1024)} KB`;
  }
  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
}
