import type {
  AnalysisRecordingWaveform,
  AudioDevice,
  AudioFeatures,
  AudioLibraryItem,
  AudioLibraryRecordResult,
  AudioMode,
  AudioParamsUpdate,
  AudioStartConfig,
  AudioStatus,
  BatchRenderRequest,
  BatchRenderResult,
  ImportGroupSource,
  MediaExportRequest,
  MediaExportResult,
  PngExportRequest,
  PngExportResult,
  RawAudioRecording
} from '../shared/audio';

declare global {
  interface Window {
    sampleMangler: {
      audio: {
        listDevices: () => Promise<AudioDevice[]>;
        start: (config: AudioStartConfig) => Promise<void>;
        stop: () => Promise<void>;
        setMode: (mode: AudioMode) => Promise<void>;
        setParams: (params: AudioParamsUpdate) => Promise<void>;
        getLatestFeatures: () => Promise<AudioFeatures>;
        startAnalysisRecording: (config: AudioStartConfig) => Promise<void>;
        getAnalysisRecordingWaveform: () => Promise<AnalysisRecordingWaveform>;
        stopAnalysisRecording: () => Promise<RawAudioRecording>;
        onStatus: (listener: (status: AudioStatus) => void) => () => void;
      };
      library: {
        list: () => Promise<AudioLibraryItem[]>;
        import: () => Promise<AudioLibraryItem[]>;
        importFiles: (filePaths: string[]) => Promise<AudioLibraryItem[]>;
        importDroppedFiles: (files: File[]) => Promise<AudioLibraryItem[]>;
        addExistingToImportGroup: (itemIds: string[]) => Promise<ImportGroupSource[]>;
        delete: (id: string) => Promise<void>;
        startRecording: (config: AudioStartConfig) => Promise<void>;
        getRecordingWaveform: () => Promise<AnalysisRecordingWaveform>;
        stopRecording: (name: string) => Promise<AudioLibraryRecordResult>;
      };
      importGroup: {
        get: () => Promise<ImportGroupSource[]>;
        setSources: (sources: ImportGroupSource[]) => Promise<ImportGroupSource[]>;
        clear: () => Promise<ImportGroupSource[]>;
      };
      composite: {
        renderOne: (request: BatchRenderRequest) => Promise<BatchRenderResult>;
        renderBatch: (request: BatchRenderRequest) => Promise<BatchRenderResult>;
        cancelBatch: () => Promise<void>;
      };
      art: {
        exportPng: (request: PngExportRequest) => Promise<PngExportResult>;
        exportMedia: (request: MediaExportRequest) => Promise<MediaExportResult>;
      };
    };
  }
}
