import { useState, useCallback, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDropzone } from 'react-dropzone';
import { documentAPI } from '../services/api';
import toast from 'react-hot-toast';
import { FiShield, FiCamera, FiFile, FiX, FiCheckCircle, FiAlertCircle, FiExternalLink, FiVideo } from 'react-icons/fi';

const imageAccept = {
  'image/jpeg': ['.jpeg', '.jpg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const stopTracks = (stream) => {
  stream?.getTracks?.().forEach((t) => t.stop());
};

const captureVideoFrameToFile = (video) =>
  new Promise((resolve, reject) => {
    if (!video || video.readyState < 2) {
      reject(new Error('Video not ready'));
      return;
    }
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) {
      reject(new Error('Invalid video dimensions'));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not capture image'));
          return;
        }
        const name = `live-selfie-${Date.now()}.jpg`;
        resolve(new File([blob], name, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92
    );
  });

const ReclaimOwnership = () => {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [selfie, setSelfie] = useState(null);
  const [idFile, setIdFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  /** @type {'camera' | 'upload'} */
  const [selfieMode, setSelfieMode] = useState('camera');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [selfiePreviewUrl, setSelfiePreviewUrl] = useState(null);

  useEffect(() => {
    if (!selfie) {
      setSelfiePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selfie);
    setSelfiePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selfie]);

  useEffect(() => {
    return () => {
      stopTracks(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  const attachStreamToVideo = useCallback((stream) => {
    const el = videoRef.current;
    if (el) {
      el.srcObject = stream;
      el.play().catch(() => {});
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error(t('ownershipPage.cameraNoDevice'));
      return;
    }
    setCameraBusy(true);
    stopTracks(streamRef.current);
    streamRef.current = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      attachStreamToVideo(stream);
      setCameraOn(true);
      setSelfie(null);
      setResult(null);
    } catch (e) {
      stopTracks(streamRef.current);
      streamRef.current = null;
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
        toast.error(t('ownershipPage.cameraPermissionDenied'));
      } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
        toast.error(t('ownershipPage.cameraNoDevice'));
      } else {
        toast.error(e.message || 'Camera error');
      }
    } finally {
      setCameraBusy(false);
    }
  }, [attachStreamToVideo, t]);

  const stopCamera = useCallback(() => {
    stopTracks(streamRef.current);
    streamRef.current = null;
    const el = videoRef.current;
    if (el) el.srcObject = null;
    setCameraOn(false);
  }, []);

  const handleCaptureSelfie = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;
    try {
      const file = await captureVideoFrameToFile(video);
      setSelfie(file);
      stopCamera();
      setResult(null);
    } catch (err) {
      toast.error(err.message || 'Capture failed');
    }
  }, [stopCamera]);

  const switchToUploadMode = () => {
    stopCamera();
    setSelfieMode('upload');
    setSelfie(null);
    setResult(null);
  };

  const switchToCameraMode = () => {
    setSelfieMode('camera');
    setSelfie(null);
    setResult(null);
  };

  const onDropSelfie = useCallback((files) => {
    if (files[0]) {
      setSelfie(files[0]);
      setResult(null);
    }
  }, []);

  const onDropId = useCallback((files) => {
    if (files[0]) {
      setIdFile(files[0]);
      setResult(null);
    }
  }, []);

  const selfieDrop = useDropzone({
    onDrop: onDropSelfie,
    accept: imageAccept,
    maxSize: 25 * 1024 * 1024,
    multiple: false,
  });

  const idDrop = useDropzone({
    onDrop: onDropId,
    maxSize: 100 * 1024 * 1024,
    multiple: false,
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selfie || !idFile) {
      toast.error(t('ownershipPage.needSelfieAndId'));
      return;
    }

    setSubmitting(true);
    setResult(null);
    try {
      const data = await documentAPI.reclaimOwnership({
        selfieFile: selfie,
        idFile,
      });
      setResult({ ok: true, data });
      toast.success(t('ownershipPage.successTitle'));
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Request failed';
      const score = err.response?.data?.similarityPercent;
      setResult({ ok: false, error: msg, similarityPercent: score });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const hasSelfie = Boolean(selfie);

  return (
    <div className="min-h-screen pt-20 pb-12 px-4">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-3 rounded-2xl bg-brand-500/10 border border-brand-500/20">
            <FiShield size={28} className="text-brand-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">{t('ownershipPage.title')}</h1>
            <p className="text-slate-500 text-sm mt-0.5">{t('ownershipPage.subtitle')}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-8 space-y-6">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
                <FiCamera size={16} className="text-brand-400" />
                {t('ownershipPage.selfie')}
              </label>
              <div className="flex flex-wrap gap-2">
                {selfieMode === 'camera' ? (
                  <button
                    type="button"
                    onClick={switchToUploadMode}
                    className="text-xs px-3 py-1.5 rounded-lg border border-dark-600 text-slate-400 hover:text-white hover:border-dark-500 transition-colors"
                  >
                    {t('ownershipPage.selfieUploadFallback')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={switchToCameraMode}
                    className="text-xs px-3 py-1.5 rounded-lg border border-brand-500/40 text-brand-400 hover:bg-brand-500/10 transition-colors"
                  >
                    {t('ownershipPage.selfieUseCamera')}
                  </button>
                )}
              </div>
            </div>

            {selfieMode === 'camera' && (
              <div className="rounded-2xl border border-dark-600 bg-dark-800/40 overflow-hidden">
                <div className="px-4 py-3 border-b border-dark-700/80 flex items-center gap-2">
                  <FiVideo size={16} className="text-brand-400" />
                  <div>
                    <p className="text-sm font-medium text-white">{t('ownershipPage.selfieLiveTitle')}</p>
                    <p className="text-xs text-slate-500">{t('ownershipPage.selfieLiveSubtitle')}</p>
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  <div className="relative aspect-[4/3] max-h-[320px] mx-auto rounded-xl overflow-hidden bg-black border border-dark-700">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className={`absolute inset-0 w-full h-full object-cover ${cameraOn && !hasSelfie ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
                      style={{ transform: 'scaleX(-1)' }}
                      aria-hidden={!cameraOn || hasSelfie}
                    />
                    {hasSelfie && selfieMode === 'camera' && selfiePreviewUrl && (
                      <img
                        src={selfiePreviewUrl}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    )}
                    {!cameraOn && !hasSelfie && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 text-sm px-4 text-center">
                        {t('ownershipPage.cameraIdle')}
                      </div>
                    )}
                    {cameraOn && !hasSelfie && (
                      <div className="absolute bottom-0 left-0 right-0 py-2 px-3 bg-gradient-to-t from-black/80 to-transparent">
                        <p className="text-xs text-slate-300 text-center">{t('ownershipPage.cameraActive')}</p>
                      </div>
                    )}
                  </div>

                  {hasSelfie && selfieMode === 'camera' ? (
                    <div className="flex flex-wrap gap-2 justify-center">
                      <p className="w-full text-center text-xs text-emerald-400/90 mb-1">{t('ownershipPage.capturedPreview')}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setSelfie(null);
                          startCamera();
                        }}
                        className="px-4 py-2 rounded-xl bg-dark-700 text-slate-200 text-sm hover:bg-dark-600 transition-colors"
                      >
                        {t('ownershipPage.retakeSelfie')}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2 justify-center">
                      {!cameraOn ? (
                        <button
                          type="button"
                          onClick={startCamera}
                          disabled={cameraBusy}
                          className="px-5 py-2.5 rounded-xl bg-brand-500 text-white text-sm font-medium hover:bg-brand-600 disabled:opacity-50"
                        >
                          {cameraBusy ? '…' : t('ownershipPage.startCamera')}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={handleCaptureSelfie}
                            className="px-5 py-2.5 rounded-xl bg-brand-500 text-white text-sm font-medium hover:bg-brand-600"
                          >
                            {t('ownershipPage.captureSelfie')}
                          </button>
                          <button
                            type="button"
                            onClick={stopCamera}
                            className="px-4 py-2.5 rounded-xl border border-dark-600 text-slate-300 text-sm hover:bg-dark-700/50"
                          >
                            {t('ownershipPage.stopCamera')}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {selfieMode === 'upload' && (
              <div
                {...selfieDrop.getRootProps()}
                className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                  selfieDrop.isDragActive ? 'border-brand-400 bg-brand-500/5' : 'border-dark-600 hover:border-dark-500 bg-dark-800/40'
                }`}
              >
                <input {...selfieDrop.getInputProps()} />
                {selfie ? (
                  <div className="flex items-center justify-center gap-3">
                    <FiFile className="text-brand-400" />
                    <span className="text-white text-sm truncate max-w-[240px]">{selfie.name}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelfie(null);
                      }}
                      className="p-1 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10"
                    >
                      <FiX />
                    </button>
                  </div>
                ) : (
                  <p className="text-slate-500 text-sm">{t('ownershipPage.selfieHint')}</p>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2">
              <FiFile size={16} className="text-brand-400" />
              {t('ownershipPage.idScan')}
            </label>
            <div
              {...idDrop.getRootProps()}
              className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                idDrop.isDragActive ? 'border-brand-400 bg-brand-500/5' : 'border-dark-600 hover:border-dark-500 bg-dark-800/40'
              }`}
            >
              <input {...idDrop.getInputProps()} />
              {idFile ? (
                <div className="flex items-center justify-center gap-3">
                  <FiFile className="text-brand-400" />
                  <span className="text-white text-sm truncate max-w-[240px]">{idFile.name}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIdFile(null);
                    }}
                    className="p-1 rounded-lg text-slate-500 hover:text-red-400"
                  >
                    <FiX />
                  </button>
                </div>
              ) : (
                <p className="text-slate-500 text-sm">{t('ownershipPage.idScanHint')}</p>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !selfie || !idFile}
            className="w-full btn-accent py-3.5 rounded-xl font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {submitting ? t('ownershipPage.submitting') : t('ownershipPage.submit')}
          </button>
        </form>

        {result?.ok && (
          <div className="mt-8 p-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/5">
            <div className="flex items-start gap-3">
              <FiCheckCircle className="text-emerald-400 shrink-0 mt-0.5" size={22} />
              <div className="space-y-2 text-sm">
                <p className="text-emerald-200 font-medium">{result.data.message}</p>
                {result.data.similarityPercent != null && (
                  <p className="text-slate-400">
                    {t('ownershipPage.matchScore')}:{' '}
                    <span className="text-white font-mono">{Number(result.data.similarityPercent).toFixed(1)}%</span>
                  </p>
                )}
                {result.data.previousOwner && (
                  <p className="text-slate-400">
                    {t('ownershipPage.previousOwner')}:{' '}
                    <span className="text-slate-300 font-mono text-xs break-all">{result.data.previousOwner}</span>
                  </p>
                )}
                <Link
                  to={`/documents/${result.data.documentId}`}
                  className="inline-flex items-center gap-2 text-brand-400 hover:text-brand-300 mt-2"
                >
                  {t('ownershipPage.viewDocument')}
                  <FiExternalLink size={14} />
                </Link>
                <div className="pt-4 mt-4 border-t border-dark-600/80">
                  <p className="text-amber-200/90 font-medium text-xs uppercase tracking-wide">{t('ownershipPage.blockchainNote')}</p>
                  <p className="text-slate-500 text-xs mt-1 leading-relaxed">{t('ownershipPage.blockchainNoteBody')}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {result && !result.ok && (
          <div className="mt-8 p-6 rounded-2xl border border-red-500/25 bg-red-500/5 flex gap-3">
            <FiAlertCircle className="text-red-400 shrink-0 mt-0.5" size={22} />
            <div className="text-sm">
              <p className="text-red-200/95">{result.error}</p>
              {result.similarityPercent != null && (
                <p className="text-slate-500 mt-2">
                  {t('ownershipPage.matchScore')}: {Number(result.similarityPercent).toFixed(1)}%
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReclaimOwnership;
