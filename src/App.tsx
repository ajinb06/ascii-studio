import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GalleryView } from './components/GalleryView';
import { Header } from './components/Header';
import { LeftSidebar } from './components/LeftSidebar';
import { MainWorkspace } from './components/MainWorkspace';
import { RightSettingsPanel } from './components/RightSettingsPanel';
import { SaveArtworkDialog } from './components/SaveArtworkDialog';
import { TextStudioView } from './components/TextStudioView';
import { GifExportDialog } from './components/GifExportDialog';
import { GifStudioView } from './components/GifStudioView';
import { VideoAnimationStage } from './components/VideoAnimationStage';
import { VideoExportDialog } from './components/VideoExportDialog';
import {
  CHARACTER_PRESETS,
  DEFAULT_CONVERSION_SETTINGS,
} from './constants/charsets';
import {
  DEFAULT_VIDEO_ANIMATION_FPS,
  ImageFrameProcessor,
  VideoAnimationCancelledError,
  VideoFrameProcessor,
  conversionSettingsKey,
  convertPixelsToAscii,
  exportAsciiAsPng,
  exportAsciiAsTxt,
  buildGifAnimationData,
  generateVideoAsciiAnimation,
  getVideoAnimationFrameCount,
  loadGifFromFile,
  loadImageFromFile,
  loadVideoFromFile,
  runGuardedLoad,
  releaseLoadedGif,
  releaseLoadedImage,
  releaseLoadedVideo,
} from './engine';
import {
  DEFAULT_TEXT_CONTENT,
  DEFAULT_TEXT_TYPOGRAPHY,
} from './engine/text/textRenderer';
import { buildArtworkDraft } from './gallery/artworkBuilder';
import { buildDefaultArtworkName } from './gallery/artworkModel';
import { useGifAnimation } from './hooks/useGifAnimation';
import { useRequestGuard } from './hooks/useRequestGuard';
import { useVideoPlayback } from './hooks/useVideoPlayback';
import { saveArtwork } from './storage/artworkStore';
import { AsciiAnimationData, VideoAnimationFps } from './types/animation';
import { GallerySourceType } from './types/gallery';
import { LoadedGif } from './types/gif';
import { TextTypographySettings } from './types/text';
import {
  AsciiOutput,
  CharacterPresetId,
  ConversionSettings,
  LoadedImage,
  LoadedVideo,
  SystemStatus,
  WorkspaceMode,
} from './types/ascii';

export function App() {
  const [activeMode, setActiveMode] = useState<WorkspaceMode>('image');
  const [settings, setSettings] = useState<ConversionSettings>(DEFAULT_CONVERSION_SETTINGS);
  const [loadedImage, setLoadedImage] = useState<LoadedImage | null>(null);
  const [loadedVideo, setLoadedVideo] = useState<LoadedVideo | null>(null);
  const [imageStatus, setImageStatus] = useState<SystemStatus>('idle');
  const [videoStatus, setVideoStatus] = useState<SystemStatus>('idle');
  const [imageError, setImageError] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [isVideoExportOpen, setIsVideoExportOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [isSaveDialogOpen, setIsSaveDialogOpen] = useState(false);
  const [isSavingArtwork, setIsSavingArtwork] = useState(false);
  const [saveArtworkError, setSaveArtworkError] = useState<string | null>(null);
  const [saveDefaultName, setSaveDefaultName] = useState('');
  const [isTextStudioOpen, setIsTextStudioOpen] = useState(false);
  const [textContent, setTextContent] = useState(DEFAULT_TEXT_CONTENT);
  const [textTypography, setTextTypography] = useState<TextTypographySettings>(
    DEFAULT_TEXT_TYPOGRAPHY,
  );
  const [loadedGif, setLoadedGif] = useState<LoadedGif | null>(null);
  const [gifStatus, setGifStatus] = useState<SystemStatus>('idle');
  const [gifError, setGifError] = useState<string | null>(null);
  const [videoAnimationFps, setVideoAnimationFps] = useState<VideoAnimationFps>(
    DEFAULT_VIDEO_ANIMATION_FPS,
  );
  const [videoAnimation, setVideoAnimation] = useState<AsciiAnimationData | null>(null);
  const [videoAnimationStatus, setVideoAnimationStatus] = useState<
    'idle' | 'generating' | 'error'
  >('idle');
  const [videoAnimationProgress, setVideoAnimationProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [videoAnimationError, setVideoAnimationError] = useState<string | null>(null);
  const [isAnimationPreview, setIsAnimationPreview] = useState(false);
  const [isVideoAnimationPlaying, setIsVideoAnimationPlaying] = useState(false);
  const [gifExportTarget, setGifExportTarget] = useState<'gif' | 'video' | null>(null);
  const [videoAnimationResumeRequest, setVideoAnimationResumeRequest] = useState(0);

  const imageLoadGuard = useRequestGuard();
  const videoLoadGuard = useRequestGuard();
  const gifLoadGuard = useRequestGuard();

  const loadedImageRef = useRef<LoadedImage | null>(null);
  const loadedVideoRef = useRef<LoadedVideo | null>(null);
  const loadedGifRef = useRef<LoadedGif | null>(null);
  const videoPreRef = useRef<HTMLPreElement | null>(null);
  const gifPreRef = useRef<HTMLPreElement | null>(null);
  const videoAnimationPreRef = useRef<HTMLPreElement | null>(null);
  const animationAbortRef = useRef<AbortController | null>(null);
  const gifLoadAbortRef = useRef<AbortController | null>(null);
  const imageProcessorRef = useRef<ImageFrameProcessor | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const exportResumeRef = useRef({ gif: false, video: false });

  loadedImageRef.current = loadedImage;
  loadedVideoRef.current = loadedVideo;
  loadedGifRef.current = loadedGif;

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      animationAbortRef.current?.abort();
      gifLoadAbortRef.current?.abort();
      imageProcessorRef.current?.dispose();
      imageProcessorRef.current = null;
      releaseLoadedImage(loadedImageRef.current);
      releaseLoadedVideo(loadedVideoRef.current);
      releaseLoadedGif(loadedGifRef.current);
    };
  }, []);

  // A different video invalidates any animation built from the old one.
  useEffect(() => {
    animationAbortRef.current?.abort();
    animationAbortRef.current = null;
    setVideoAnimation(null);
    setIsAnimationPreview(false);
    setVideoAnimationStatus('idle');
    setVideoAnimationProgress(null);
    setVideoAnimationError(null);
  }, [loadedVideo]);

  const cancelVideoAnimationGeneration = useCallback(() => {
    animationAbortRef.current?.abort();
    animationAbortRef.current = null;
    setVideoAnimationStatus('idle');
    setVideoAnimationProgress(null);
  }, []);

  const showTransientNotice = (message: string) => {
    setExportNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setExportNotice((current) => (current === message ? null : current));
      noticeTimerRef.current = null;
    }, 3000);
  };

  const handleSelectFile = async (file: File) => {
    setImageError(null);
    setExportNotice(null);
    setImageStatus('loading');

    await runGuardedLoad({
      guard: imageLoadGuard,
      load: () => loadImageFromFile(file),
      onSuccess: (nextImage) => {
        releaseLoadedImage(loadedImageRef.current);
        setLoadedImage(nextImage);
        setImageStatus('ready');
      },
      onError: (message) => {
        setImageError(message);
        setImageStatus(loadedImageRef.current ? 'ready' : 'error');
      },
      describeError: (err) =>
        err instanceof Error ? err.message : 'Unexpected error while loading image.',
      onDiscard: (nextImage) => releaseLoadedImage(nextImage),
    });
  };

  const handleClearImage = () => {
    imageLoadGuard.invalidate();
    imageProcessorRef.current?.dispose();
    imageProcessorRef.current = null;
    releaseLoadedImage(loadedImageRef.current);
    setLoadedImage(null);
    setImageError(null);
    setExportNotice(null);
    setImageStatus('idle');
  };

  const handleSelectVideoFile = async (file: File) => {
    setVideoError(null);
    setVideoStatus('loading');

    await runGuardedLoad({
      guard: videoLoadGuard,
      load: () => loadVideoFromFile(file),
      onSuccess: (nextVideo) => {
        releaseLoadedVideo(loadedVideoRef.current);
        setLoadedVideo(nextVideo);
        setVideoStatus('ready');
      },
      onError: (message) => {
        setVideoError(message);
        setVideoStatus(loadedVideoRef.current ? 'ready' : 'error');
      },
      describeError: (err) =>
        err instanceof Error ? err.message : 'Unexpected error while loading video.',
      onDiscard: (nextVideo) => releaseLoadedVideo(nextVideo),
    });
  };

  const handleClearVideo = useCallback(() => {
    videoLoadGuard.invalidate();
    cancelVideoAnimationGeneration();
    releaseLoadedVideo(loadedVideoRef.current);
    setLoadedVideo(null);
    setVideoError(null);
    setVideoStatus('idle');
    setIsVideoExportOpen(false);
    setVideoAnimation(null);
    setIsAnimationPreview(false);
    setVideoAnimationError(null);
    setGifExportTarget(null);
  }, [cancelVideoAnimationGeneration, videoLoadGuard]);

  const handlePlaybackError = useCallback((message: string) => {
    setVideoError(message);
    setVideoStatus('error');
  }, []);

  const handleSelectGifFile = async (file: File) => {
    // A replaced selection must not spend time decoding or falling back.
    gifLoadAbortRef.current?.abort();
    const controller = new AbortController();
    gifLoadAbortRef.current = controller;

    setGifError(null);
    setGifStatus('loading');

    await runGuardedLoad({
      guard: gifLoadGuard,
      load: () => loadGifFromFile(file, { signal: controller.signal }),
      onSuccess: (nextGif) => {
        releaseLoadedGif(loadedGifRef.current);
        setLoadedGif(nextGif);
        setGifStatus('ready');
      },
      onError: (message) => {
        setGifError(message);
        setGifStatus(loadedGifRef.current ? 'ready' : 'error');
      },
      describeError: (error) =>
        error instanceof Error ? error.message : 'Unexpected error while loading the GIF.',
      onDiscard: (nextGif) => releaseLoadedGif(nextGif),
    });

    if (gifLoadAbortRef.current === controller) {
      gifLoadAbortRef.current = null;
    }
  };

  const handleClearGif = useCallback(() => {
    gifLoadAbortRef.current?.abort();
    gifLoadAbortRef.current = null;
    gifLoadGuard.invalidate();
    releaseLoadedGif(loadedGifRef.current);
    setLoadedGif(null);
    setGifError(null);
    setGifStatus('idle');
    setGifExportTarget(null);
  }, [gifLoadGuard]);

  const handleGifProcessingError = useCallback((message: string) => {
    setGifError(message);
    setGifStatus('error');
  }, []);

  const videoPlayback = useVideoPlayback({
    loadedVideo,
    settings,
    isActive:
      !isGalleryOpen &&
      !isTextStudioOpen &&
      activeMode === 'video' &&
      !isAnimationPreview &&
      gifExportTarget === null &&
      videoAnimationStatus !== 'generating',
    preElementRef: videoPreRef,
    onPlaybackError: handlePlaybackError,
  });

  const gifAnimation = useGifAnimation({
    loadedGif,
    settings,
    isActive:
      !isGalleryOpen &&
      !isTextStudioOpen &&
      activeMode === 'gif' &&
      gifExportTarget === null,
    preElementRef: gifPreRef,
    onError: handleGifProcessingError,
  });

  const gifExportAnimation = useMemo(
    () =>
      loadedGif && gifAnimation.frames
        ? buildGifAnimationData(loadedGif, gifAnimation.frames, settings)
        : null,
    [loadedGif, gifAnimation.frames, settings],
  );

  const handleOpenGifExport = (target: 'gif' | 'video') => {
    exportResumeRef.current = {
      gif: target === 'gif' && gifAnimation.isPlaying,
      video: target === 'video' && isVideoAnimationPlaying,
    };
    if (target === 'gif') {
      gifAnimation.pause();
    }
    setGifExportTarget(target);
  };

  const handleCloseGifExport = () => {
    const resume = exportResumeRef.current;
    exportResumeRef.current = { gif: false, video: false };
    setGifExportTarget(null);
    if (resume.gif) gifAnimation.play();
    if (resume.video) setVideoAnimationResumeRequest((value) => value + 1);
  };

  const handleGenerateVideoAnimation = async () => {
    const video = loadedVideoRef.current;
    if (!video || animationAbortRef.current) return;

    videoPlayback.pause();
    setVideoAnimationError(null);
    setVideoAnimationStatus('generating');
    setIsAnimationPreview(false);
    setVideoAnimationProgress({
      current: 0,
      total: getVideoAnimationFrameCount(video.duration, videoAnimationFps),
    });

    const controller = new AbortController();
    animationAbortRef.current = controller;

    try {
      const animation = await generateVideoAsciiAnimation({
        video,
        settings,
        fps: videoAnimationFps,
        signal: controller.signal,
        onProgress: (current, total) => {
          setVideoAnimationProgress({ current, total });
        },
      });

      if (controller.signal.aborted) return;

      setVideoAnimation(animation);
      setVideoAnimationStatus('idle');
      setVideoAnimationProgress(null);
      setIsAnimationPreview(true);
    } catch (error) {
      if (
        error instanceof VideoAnimationCancelledError ||
        controller.signal.aborted
      ) {
        setVideoAnimationStatus('idle');
      } else {
        setVideoAnimationError(
          error instanceof Error
            ? error.message
            : 'Could not generate the ASCII animation.',
        );
        setVideoAnimationStatus('error');
      }
      setVideoAnimationProgress(null);
    } finally {
      if (animationAbortRef.current === controller) {
        animationAbortRef.current = null;
      }
    }
  };

  const handleSelectPreset = (presetId: Exclude<CharacterPresetId, 'custom'>) => {
    const preset = CHARACTER_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;

    setSettings((prev) => ({
      ...prev,
      presetId: preset.id,
      charset: preset.charset,
    }));
  };

  const handleCustomCharsetChange = (nextCharset: string) => {
    const matchedPreset = CHARACTER_PRESETS.find((item) => item.charset === nextCharset);
    setSettings((prev) => ({
      ...prev,
      presetId: matchedPreset ? matchedPreset.id : 'custom',
      charset: nextCharset,
    }));
  };

  const handleRestoreDefaultRamp = () => {
    const defaultPreset = CHARACTER_PRESETS[0];
    setSettings((prev) => ({
      ...prev,
      presetId: defaultPreset.id,
      charset: defaultPreset.charset,
    }));
  };

  const handleUpdateSetting = <K extends keyof ConversionSettings>(
    key: K,
    value: ConversionSettings[K],
  ) => {
    setSettings((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleResetDefaults = () => {
    setSettings(DEFAULT_CONVERSION_SETTINGS);
  };

  const handleModeChange = (mode: WorkspaceMode) => {
    if (mode !== 'video') {
      cancelVideoAnimationGeneration();
    }
    setIsGalleryOpen(false);
    setIsTextStudioOpen(false);
    setActiveMode(mode);
  };

  const handleOpenGallery = () => {
    cancelVideoAnimationGeneration();
    setIsVideoExportOpen(false);
    setIsTextStudioOpen(false);
    setIsGalleryOpen(true);
  };

  const handleOpenTextStudio = () => {
    cancelVideoAnimationGeneration();
    setIsVideoExportOpen(false);
    setIsGalleryOpen(false);
    setIsTextStudioOpen(true);
  };

  const handleTextTypographyChange = <K extends keyof TextTypographySettings>(
    key: K,
    value: TextTypographySettings[K],
  ) => {
    setTextTypography((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetTextTypography = () => {
    setTextTypography(DEFAULT_TEXT_TYPOGRAPHY);
  };

  const openSaveArtworkDialog = () => {
    const sourceFileName =
      activeMode === 'video' ? loadedVideo?.fileName : loadedImage?.fileName;
    if (!sourceFileName) return;

    setSaveArtworkError(null);
    setSaveDefaultName(
      buildDefaultArtworkName(sourceFileName, {
        timeSeconds: activeMode === 'video' ? videoPlayback.currentTime : undefined,
      }),
    );
    setIsSaveDialogOpen(true);
  };

  const closeSaveArtworkDialog = useCallback(() => {
    if (isSavingArtwork) return;
    setIsSaveDialogOpen(false);
    setSaveArtworkError(null);
  }, [isSavingArtwork]);

  const handleSaveArtwork = async (name: string) => {
    if (isSavingArtwork) return;
    setIsSavingArtwork(true);
    setSaveArtworkError(null);

    let processor: VideoFrameProcessor | null = null;

    try {
      let ascii: AsciiOutput | null = null;
      let sourceType: GallerySourceType = 'image';
      let sourceFileName = '';

      if (activeMode === 'video') {
        if (!loadedVideo) {
          throw new Error('Load a video before saving a frame.');
        }
        processor = new VideoFrameProcessor();
        ascii = processor.processFrame(loadedVideo.element, settings);
        sourceType = 'video-frame';
        sourceFileName = loadedVideo.fileName;
      } else {
        if (!loadedImage || !asciiOutput) {
          throw new Error('Load an image before saving artwork.');
        }
        ascii = asciiOutput;
        sourceType = 'image';
        sourceFileName = loadedImage.fileName;
      }

      if (!ascii) {
        throw new Error('The current frame is not ready yet. Wait a moment, then try again.');
      }

      const draft = await buildArtworkDraft({
        name,
        sourceType,
        sourceFileName,
        ascii,
        settings,
      });
      const saved = await saveArtwork(draft);

      setIsSaveDialogOpen(false);
      showTransientNotice(`Saved "${saved.name}" to Gallery`);
    } catch (error) {
      setSaveArtworkError(
        error instanceof Error ? error.message : 'Could not save the artwork.',
      );
    } finally {
      processor?.dispose();
      setIsSavingArtwork(false);
    }
  };

  // Stage 1 (Image): Pixel extraction via offscreen Canvas
  const pixelExtractionResult = useMemo(() => {
    if (!loadedImage) {
      return { grid: null, error: null as string | null };
    }

    try {
      const processor =
        imageProcessorRef.current ??
        (imageProcessorRef.current = new ImageFrameProcessor());
      const grid = processor.extractPixelGrid(loadedImage, settings.outputWidth);
      return { grid, error: null as string | null };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Canvas pixel extraction failed.';
      return { grid: null, error: message };
    }
  }, [loadedImage, settings.outputWidth]);

  // Stage 2 (Image): Pure ASCII conversion
  const asciiOutput: AsciiOutput | null = useMemo(() => {
    if (!pixelExtractionResult.grid) return null;
    return convertPixelsToAscii(pixelExtractionResult.grid, settings);
  }, [
    pixelExtractionResult.grid,
    settings.charset,
    settings.brightness,
    settings.contrast,
    settings.colorMode,
    settings.monochromeColor,
  ]);

  const handleExportPng = async () => {
    if (!loadedImage || !asciiOutput) return;
    setImageError(null);
    setIsExportingPng(true);
    try {
      const savedName = await exportAsciiAsPng(asciiOutput, loadedImage.fileName, settings);
      showTransientNotice(`Exported ${savedName}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PNG export failed.';
      setImageError(message);
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleExportTxt = () => {
    if (!loadedImage || !asciiOutput) return;
    setImageError(null);
    try {
      const savedName = exportAsciiAsTxt(asciiOutput, loadedImage.fileName, settings);
      showTransientNotice(`Exported ${savedName}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TXT export failed.';
      setImageError(message);
    }
  };

  const isGeneratingVideoAnimation = videoAnimationStatus === 'generating';
  const isAnimationStale =
    videoAnimation !== null &&
    conversionSettingsKey(videoAnimation.settings) !== conversionSettingsKey(settings);

  const effectiveError =
    activeMode === 'gif'
      ? gifError
      : activeMode === 'video'
        ? videoError
        : imageError ?? pixelExtractionResult.error;

  const effectiveStatus: SystemStatus = effectiveError
    ? 'error'
    : activeMode === 'gif'
      ? gifAnimation.isProcessing
        ? 'processing'
        : loadedGif
          ? 'ready'
          : gifStatus
      : activeMode === 'video'
        ? loadedVideo
          ? isGeneratingVideoAnimation
            ? 'processing'
            : isAnimationPreview && isVideoAnimationPlaying
              ? 'processing'
              : videoPlayback.isPlaying
                ? 'processing'
                : 'ready'
          : videoStatus
        : loadedImage && asciiOutput
          ? 'ready'
          : imageStatus;

  const statusLabel =
    activeMode === 'gif'
      ? loadedGif && gifAnimation.telemetry
        ? `${gifAnimation.telemetry.columns}×${gifAnimation.telemetry.rows}`
        : undefined
      : activeMode === 'video'
        ? loadedVideo
          ? isGeneratingVideoAnimation
            ? `Generating · ${videoAnimationProgress?.current ?? 0}/${videoAnimationProgress?.total ?? '—'}`
            : isAnimationPreview && videoAnimation
              ? `Animation · ${videoAnimation.frames.length} frames`
              : videoPlayback.isPlaying
                ? `Playing · ${videoPlayback.telemetry?.columns ?? settings.outputWidth}×${videoPlayback.telemetry?.rows ?? '--'}`
                : videoPlayback.telemetry
                  ? `Ready · ${videoPlayback.telemetry.columns}×${videoPlayback.telemetry.rows}`
                  : undefined
          : undefined
        : effectiveStatus === 'ready' && asciiOutput
          ? `Ready · ${asciiOutput.columns}×${asciiOutput.rows}`
          : undefined;

  const canSaveArtwork =
    activeMode === 'video'
      ? Boolean(loadedVideo)
      : Boolean(loadedImage && asciiOutput);

  const sourceDimensions =
    activeMode === 'gif'
      ? loadedGif
        ? { width: loadedGif.width, height: loadedGif.height }
        : null
      : activeMode === 'video'
        ? loadedVideo
          ? { width: loadedVideo.width, height: loadedVideo.height }
          : null
        : loadedImage
          ? { width: loadedImage.width, height: loadedImage.height }
          : null;

  return (
    <div className="studio-shell">
      <Header
        activeMode={activeMode}
        onModeChange={handleModeChange}
        isGalleryOpen={isGalleryOpen}
        onOpenGallery={handleOpenGallery}
        isTextStudioOpen={isTextStudioOpen}
        onOpenTextStudio={handleOpenTextStudio}
        status={effectiveStatus}
        statusLabel={statusLabel}
      />

      {isGalleryOpen ? (
        <GalleryView onBackToStudio={() => setIsGalleryOpen(false)} />
      ) : isTextStudioOpen ? (
        <TextStudioView
          settings={settings}
          text={textContent}
          typography={textTypography}
          onTextChange={setTextContent}
          onTypographyChange={handleTextTypographyChange}
          onResetTypography={handleResetTextTypography}
          onUpdateSetting={handleUpdateSetting}
        />
      ) : activeMode === 'gif' ? (
        <GifStudioView
          settings={settings}
          loadedGif={loadedGif}
          status={effectiveStatus}
          errorMessage={effectiveError}
          animation={gifAnimation}
          sourceDimensions={sourceDimensions}
          preRef={gifPreRef}
          onSelectFile={handleSelectGifFile}
          onClearGif={handleClearGif}
          onDismissError={() => setGifError(null)}
          onChangeCharsetPreset={handleSelectPreset}
          onChangeCustomCharset={handleCustomCharsetChange}
          onRestoreDefaultRamp={handleRestoreDefaultRamp}
          onUpdateSetting={handleUpdateSetting}
          onResetDefaults={handleResetDefaults}
          onOpenGifExport={() => handleOpenGifExport('gif')}
        />
      ) : (
      <div className="workstation-grid">
        <LeftSidebar
          activeMode={activeMode}
          loadedImage={loadedImage}
          loadedVideo={loadedVideo}
          videoFps={videoPlayback.telemetry?.fps ?? null}
          asciiOutput={asciiOutput}
          settings={settings}
          selectedPresetId={settings.presetId}
          isExportingPng={isExportingPng}
          exportNotice={exportNotice}
          onSelectFile={handleSelectFile}
          onSelectVideoFile={handleSelectVideoFile}
          onClearImage={handleClearImage}
          onClearVideo={handleClearVideo}
          onSelectPreset={handleSelectPreset}
          onExportPng={handleExportPng}
          onExportTxt={handleExportTxt}
          onOpenVideoExport={() => setIsVideoExportOpen(true)}
          canSaveArtwork={canSaveArtwork}
          onSaveToGallery={openSaveArtworkDialog}
          animationFps={videoAnimationFps}
          onAnimationFpsChange={setVideoAnimationFps}
          isGeneratingAnimation={isGeneratingVideoAnimation}
          animationProgress={videoAnimationProgress}
          animationError={videoAnimationError}
          animationFrameCount={videoAnimation?.frames.length ?? 0}
          animationDurationMs={videoAnimation?.totalDurationMs ?? 0}
          isAnimationPreview={isAnimationPreview}
          isAnimationStale={isAnimationStale}
          onGenerateAnimation={handleGenerateVideoAnimation}
          onCancelAnimation={cancelVideoAnimationGeneration}
          onOpenAnimation={() => setIsAnimationPreview(true)}
          onBackToVideo={() => setIsAnimationPreview(false)}
          onOpenGifExport={() => handleOpenGifExport('video')}
        />

        {activeMode === 'video' && videoAnimation && isAnimationPreview ? (
          <VideoAnimationStage
            animation={videoAnimation}
            settings={settings}
            preRef={videoAnimationPreRef}
            isActive={
              !isGalleryOpen && !isTextStudioOpen && gifExportTarget === null
            }
            onBackToVideo={() => setIsAnimationPreview(false)}
            onOpenGifExport={() => handleOpenGifExport('video')}
            onPlayingChange={setIsVideoAnimationPlaying}
            resumeRequest={videoAnimationResumeRequest}
          />
        ) : (
          <MainWorkspace
            activeMode={activeMode}
            loadedImage={loadedImage}
            loadedVideo={loadedVideo}
            asciiOutput={asciiOutput}
            settings={settings}
            status={effectiveStatus}
            errorMessage={effectiveError}
            videoPreRef={videoPreRef}
            videoPlayback={{
              isPlaying: videoPlayback.isPlaying,
              currentTime: videoPlayback.currentTime,
              playbackSpeed: videoPlayback.playbackSpeed,
              telemetry: videoPlayback.telemetry,
              onTogglePlayPause: videoPlayback.togglePlayPause,
              onSeek: videoPlayback.seekTo,
              onRestart: videoPlayback.restart,
              onChangeSpeed: videoPlayback.setSpeed,
              onUnloadVideo: handleClearVideo,
              getCurrentFrameText: videoPlayback.getCurrentFrameText,
            }}
            onDismissError={() =>
              activeMode === 'video' ? setVideoError(null) : setImageError(null)
            }
            onRequestUpload={handleSelectFile}
            onRequestVideoUpload={handleSelectVideoFile}
            onChangePreviewScale={(scale) => handleUpdateSetting('previewScale', scale)}
          />
        )}

        <RightSettingsPanel
          settings={settings}
          sourceDimensions={sourceDimensions}
          onChangeCharsetPreset={handleSelectPreset}
          onChangeCustomCharset={handleCustomCharsetChange}
          onRestoreDefaultRamp={handleRestoreDefaultRamp}
          onUpdateSetting={handleUpdateSetting}
          onResetDefaults={handleResetDefaults}
        />
      </div>
      )}

      <VideoExportDialog
        open={isVideoExportOpen && activeMode === 'video' && !isGalleryOpen}
        video={loadedVideo}
        settings={settings}
        onClose={() => setIsVideoExportOpen(false)}
      />

      <GifExportDialog
        open={gifExportTarget !== null}
        animation={
          gifExportTarget === 'gif'
            ? gifExportAnimation
            : gifExportTarget === 'video'
              ? videoAnimation
              : null
        }
        onClose={handleCloseGifExport}
        onBeforeStart={() => {
          if (gifExportTarget === 'gif') gifAnimation.pause();
        }}
      />

      <SaveArtworkDialog
        open={isSaveDialogOpen}
        defaultName={saveDefaultName}
        isSaving={isSavingArtwork}
        error={saveArtworkError}
        onCancel={closeSaveArtworkDialog}
        onSave={handleSaveArtwork}
      />
    </div>
  );
}

export default App;
