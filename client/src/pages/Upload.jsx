import { useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDropzone } from 'react-dropzone';
import { useAuth } from '../context/AuthContext';
import { documentAPI } from '../services/api';
import toast from 'react-hot-toast';
import { QRCodeSVG } from 'qrcode.react';
import { FiUpload, FiFile, FiX, FiCheckCircle, FiHash, FiCopy, FiExternalLink, FiArrowRight, FiShield, FiCamera, FiCheck, FiAlertCircle } from 'react-icons/fi';
import { formatFileSize, generateHash } from '../utils/hash';
import { getExplorerUrl } from '../services/blockchain';

const DOCUMENT_TYPES = [
  { value: 'property_deed', label: 'Property Deed' },
  { value: 'affidavit', label: 'Affidavit' },
  { value: 'certificate', label: 'Certificate' },
  { value: 'agreement', label: 'Agreement' },
  { value: 'court_order', label: 'Court Order' },
  { value: 'identification', label: 'Identification' },
  { value: 'contract', label: 'Contract' },
  { value: 'will', label: 'Will' },
  { value: 'power_of_attorney', label: 'Power of Attorney' },
  { value: 'title_deed', label: 'Title Deed' },
  { value: 'marriage_certificate', label: 'Marriage Certificate' },
  { value: 'birth_certificate', label: 'Birth Certificate' },
  { value: 'educational_certificate', label: 'Educational Certificate' },
  { value: 'medical_record', label: 'Medical Record' },
  { value: 'business_license', label: 'Business License' },
  { value: 'tax_document', label: 'Tax Document' },
  { value: 'insurance', label: 'Insurance' },
  { value: 'aadhaar_card', label: 'Aadhaar Card' },
  { value: 'other', label: 'Other' },
];

// ID card types that require face verification
const FACE_VERIFY_TYPES = ['aadhaar_card', 'identification'];

const Upload = () => {
  const { t } = useTranslation();
  const { walletAddress } = useAuth();
  const navigate = useNavigate();

  const [file, setFile] = useState(null);
  const [fileHash, setFileHash] = useState('');
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadResult, setUploadResult] = useState(null);
  const [uploadShare, setUploadShare] = useState(null);
  const [dropzoneKey, setDropzoneKey] = useState(0);

  // Face verification state
  const [showCamera, setShowCamera] = useState(false);
  const [selfieFile, setSelfieFile] = useState(null);
  const [selfiePreview, setSelfiePreview] = useState(null);
  const [faceVerifying, setFaceVerifying] = useState(false);
  const [faceStep, setFaceStep] = useState('idle'); // 'idle' | 'camera' | 'preview' | 'success' | 'failed'
  const [faceError, setFaceError] = useState('');
  const [similarityPercent, setSimilarityPercent] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const onDrop = useCallback(async (acceptedFiles) => {
    if (acceptedFiles.length > 0) {
      const selectedFile = acceptedFiles[0];
      setFile(selectedFile);
      setTitle(selectedFile.name.replace(/\.[^/.]+$/, ''));

      try {
        const hash = await generateHash(selectedFile);
        setFileHash(hash);
      } catch (error) {
        console.error('Hash error:', error);
      }

      // If this is an ID card, show camera prompt
      if (FACE_VERIFY_TYPES.includes(documentType) || selectedFile.type.startsWith('image/')) {
        setFaceStep('idle');
        setFaceError('');
        setSimilarityPercent(null);
      }
    }
  }, [documentType]);

  // Camera functions
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setShowCamera(true);
      setFaceStep('camera');
      setFaceError('');
    } catch (err) {
      console.error('Camera error:', err);
      toast.error('Camera access denied. Please allow camera permissions.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setShowCamera(false);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) {
        toast.error('Failed to capture photo');
        return;
      }
      const capturedFile = new File([blob], 'selfie.jpg', { type: 'image/jpeg' });
      setSelfieFile(capturedFile);
      const reader = new FileReader();
      reader.onload = (e) => setSelfiePreview(e.target.result);
      reader.readAsDataURL(capturedFile);
      setFaceStep('preview');
      stopCamera();
    }, 'image/jpeg', 0.9);
  };

  const retakePhoto = () => {
    setSelfieFile(null);
    setSelfiePreview(null);
    setFaceError('');
    setSimilarityPercent(null);
    startCamera();
  };

  const handleSkipFaceVerify = () => {
    setSelfieFile(null);
    setSelfiePreview(null);
    setFaceStep('idle');
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'image/*': ['.jpeg', '.jpg', '.png', '.gif'],
      'application/msword': ['.doc'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'text/plain': ['.txt'],
    },
    maxSize: 100 * 1024 * 1024,
    multiple: false,
  });

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!file) { toast.error('Please select a file'); return; }
    if (!title || !documentType) { toast.error('Title and document type are required'); return; }

    // If face verification is required but not done
    if (FACE_VERIFY_TYPES.includes(documentType) && !selfieFile && faceStep !== 'idle') {
      toast.error('Please capture your selfie to verify your identity');
      return;
    }

    setUploading(true);
    setUploadProgress(10);

    try {
      // If face verification needed (Aadhaar / ID card with selfie)
      if (FACE_VERIFY_TYPES.includes(documentType) && selfieFile) {
        setUploadProgress(20);
        setFaceVerifying(true);

        const response = await documentAPI.uploadWithFace({
          file,
          title,
          documentType,
          description,
          tags,
          selfieFile,
        });

        setUploadProgress(100);
        setFaceVerifying(false);

        triggerConfetti();
        const doc = response.document;
        setUploadResult(doc);
        setSimilarityPercent(response.similarityPercent);

        const docId = doc?.id ?? doc?._id;
        if (docId) {
          try {
            const shareRes = await documentAPI.share(String(docId), 604800);
            // Fix: API returns { share: { linkId, shareUrl, ... } }
            setUploadShare(shareRes.share || shareRes);
          } catch (shareErr) {
            console.warn('Could not auto-create share link:', shareErr);
            setUploadShare(null);
          }
        }

        toast.success('Document uploaded & verified with face match!');
      } else {
        // Regular upload without face verification
        const response = await documentAPI.upload({ file, title, documentType, description, tags });

        setUploadProgress(100);
        triggerConfetti();

        const doc = response.document;
        setUploadResult(doc);

        const docId = doc?.id ?? doc?._id;
        if (docId) {
          try {
            const shareRes = await documentAPI.share(String(docId), 604800);
            setUploadShare(shareRes.share || shareRes);
          } catch (shareErr) {
            console.warn('Could not auto-create share link:', shareErr);
            setUploadShare(null);
          }
        }

        toast.success('Document uploaded & secured on blockchain!');
      }
    } catch (error) {
      console.error('Upload error:', error);
      setFaceVerifying(false);
      const errMsg = error.response?.data?.error || error.message || 'Upload failed';
      toast.error(errMsg);

      // If face verification failed, show the camera step again
      if (error.response?.status === 403 || error.response?.data?.similarityPercent != null) {
        setFaceStep('failed');
        setFaceError(error.response?.data?.error || 'Face verification failed');
        setSimilarityPercent(error.response?.data?.similarityPercent);
      }
    } finally {
      setUploading(false);
    }
  };

  const triggerConfetti = () => {
    const colors = ['#22c55e', '#16a34a', '#4ade80', '#86efac', '#ffffff'];
    for (let i = 0; i < 50; i++) {
      const confetti = document.createElement('div');
      confetti.className = 'confetti-piece';
      confetti.style.left = Math.random() * 100 + 'vw';
      confetti.style.background = colors[Math.floor(Math.random() * colors.length)];
      confetti.style.animationDelay = Math.random() * 2 + 's';
      confetti.style.animationDuration = (Math.random() * 2 + 2) + 's';
      document.body.appendChild(confetti);
      setTimeout(() => confetti.remove(), 4000);
    }
  };

  const resetForm = () => {
    setFile(null);
    setFileHash('');
    setTitle('');
    setDocumentType('');
    setDescription('');
    setTags('');
    setUploadResult(null);
    setUploadShare(null);
    setUploadProgress(0);
    setDropzoneKey((k) => k + 1);
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    toast.success('Copied!');
  };

  // ─── SUCCESS VIEW ───
  if (uploadResult) {
    const shareUrl =
      uploadShare?.shareUrl ||
      (uploadShare?.linkId ? `${window.location.origin}/verify/shared/${uploadShare.linkId}` : null);

    return (
      <div className="min-h-screen pt-20 pb-12 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="card p-8 text-center animate-bounce-in">
            {/* Success Icon */}
            <div className="relative inline-flex mb-6">
              <div className="w-24 h-24 bg-brand-500/20 rounded-full flex items-center justify-center">
                <FiCheckCircle className="text-brand-400" size={48} />
              </div>
              <div className="absolute -top-1 -right-1 w-8 h-8 bg-brand-500 rounded-full flex items-center justify-center animate-bounce-in">
                <FiShield size={16} className="text-black" />
              </div>
            </div>

            <h2 className="text-3xl font-black text-white mb-2">
              {uploadResult?.faceVerified ? 'Identity Verified!' : 'Secured on Blockchain!'}
            </h2>
            <p className="text-slate-400 mb-4">
              {uploadResult?.faceVerified
                ? 'Your document is verified with face match and secured on blockchain.'
                : 'Your document is now permanently verified and tamper-proof.'}
            </p>
            {uploadResult?.faceVerified && (
              <div className="inline-flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/30 rounded-full px-4 py-2 mb-4">
                <div className="w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                  <FiCheck size={11} className="text-black" />
                </div>
                <span className="text-emerald-400 text-sm font-semibold">
                  Face Match: {similarityPercent?.toFixed(1) || uploadResult?.similarityPercent?.toFixed(1) || '99'}%
                </span>
              </div>
            )}

            {/* Hash Info */}
            <div className="space-y-3 mb-8 text-left">
              {[
                { label: 'Blockchain TX', value: uploadResult.blockchainTxHash, color: 'text-brand-400', isTx: true },
                { label: 'Document Hash (SHA-256)', value: uploadResult.documentHash, color: 'text-purple-400' },
                { label: 'IPFS Hash', value: uploadResult.ipfsHash, color: 'text-emerald-400' },
              ].map(({ label, value, color, isTx }) => (
                <div key={label} className="bg-dark-900/80 rounded-xl p-4 border border-dark-700/60">
                  <p className="text-xs text-slate-500 mb-1.5">{label}</p>
                  <div className="flex items-center gap-2">
                    <code className={`flex-1 text-xs font-mono ${color} break-all leading-relaxed`}>{value}</code>
                    <button onClick={() => copyToClipboard(value)} className="btn-icon flex-shrink-0">
                      <FiCopy size={13} />
                    </button>
                    {isTx && (
                      <a href={getExplorerUrl(value)} target="_blank" rel="noopener noreferrer" className="btn-icon flex-shrink-0">
                        <FiExternalLink size={13} />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Share link (real UUID from API — not document id) */}
            <div className="bg-dark-900/80 rounded-2xl p-6 mb-8 border border-dark-700/60">
              <p className="text-xs text-slate-500 mb-4 text-center">Share verification link</p>
              {shareUrl ? (
                <>
                  <div className="flex justify-center mb-4">
                    <div className="bg-white p-4 rounded-2xl shadow-lg">
                      <QRCodeSVG value={shareUrl} size={160} level="H" includeMargin />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono text-brand-400 bg-dark-800 p-2 rounded-lg break-all">{shareUrl}</code>
                    <button type="button" onClick={() => copyToClipboard(shareUrl)} className="btn-icon">
                      <FiCopy size={13} />
                    </button>
                  </div>
                </>
              ) : (
                <div className="text-center space-y-3">
                  <p className="text-sm text-slate-500">
                    Share link could not be created automatically. Open the document to generate one from the Share tab.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(`/documents/${uploadResult.id ?? uploadResult._id}`)}
                    className="btn-secondary text-sm py-2 px-4"
                  >
                    Open document
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button onClick={() => navigate('/dashboard')} className="btn-accent flex-1 flex items-center justify-center gap-2 py-3">
                <FiShield size={16} />
                View Dashboard
              </button>
              <button onClick={resetForm} className="btn-secondary flex-1 flex items-center justify-center gap-2 py-3">
                <FiUpload size={16} />
                Upload Another
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── UPLOAD FORM ───
  return (
    <div className="min-h-screen pt-20 pb-12 px-4">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-black text-white mb-2">Upload Document</h1>
          <p className="text-slate-500">Your file is hashed locally before upload. Nothing is stored unprotected.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">

          {/* Drop Zone */}
          <div
            key={dropzoneKey}
            {...getRootProps()}
            className={`card-glow p-10 text-center cursor-pointer transition-all duration-300 border-2 border-dashed ${
              isDragActive
                ? 'border-brand-500 bg-brand-500/5'
                : 'border-dark-600/60 hover:border-brand-500/30'
            }`}
          >
            <input {...getInputProps()} />
            {file ? (
              <div className="flex items-center justify-center gap-4">
                <div className="w-14 h-14 bg-brand-500/15 rounded-xl flex items-center justify-center">
                  <FiFile className="text-brand-400 text-xl" />
                </div>
                <div className="text-left flex-1">
                  <p className="text-white font-semibold">{file.name}</p>
                  <p className="text-sm text-slate-500">{formatFileSize(file.size)}</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setFile(null); setFileHash(''); }}
                  className="btn-icon"
                >
                  <FiX size={16} />
                </button>
              </div>
            ) : (
              <div>
                <div className="w-16 h-16 mx-auto bg-brand-500/10 rounded-2xl flex items-center justify-center mb-4">
                  <FiUpload className="text-brand-400 text-2xl" />
                </div>
                <p className="text-white font-semibold mb-1">
                  {isDragActive ? 'Drop your file here...' : 'Drag & drop or click to select'}
                </p>
                <p className="text-xs text-slate-600">PDF, Images, Word docs, Text · Max 100MB</p>
              </div>
            )}
          </div>

          {/* Hash Display */}
          {fileHash && (
            <div className="card p-4 border border-purple-500/10 bg-purple-500/5">
              <div className="flex items-center gap-2 mb-2">
                <FiHash className="text-purple-400" size={14} />
                <span className="text-sm font-semibold text-white">Local SHA-256 Hash</span>
              </div>
              <code className="text-xs text-purple-400 font-mono break-all leading-relaxed">{fileHash}</code>
            </div>
          )}

          {/* Form Fields */}
          <div className="card p-6 space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Document Title <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Property Deed - 123 Main Street"
                className="input-field"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Document Type <span className="text-red-400">*</span>
              </label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                className="input-field"
                required
              >
                <option value="">Select document type...</option>
                {DOCUMENT_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of this document (optional)"
                className="input-field min-h-[80px] resize-y"
                rows={3}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">Tags</label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="property, legal, important (comma-separated)"
                className="input-field"
              />
            </div>
          </div>

          {/* Face Verification Section — shown when ID card selected */}
          {file && FACE_VERIFY_TYPES.includes(documentType) && (
            <div className="card border-2 border-brand-500/30 p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-brand-500/15 rounded-xl flex items-center justify-center flex-shrink-0">
                  <FiCamera className="text-brand-400" size={20} />
                </div>
                <div>
                  <h3 className="text-white font-bold text-sm">Identity Verification Required</h3>
                  <p className="text-slate-500 text-xs">Your selfie will be compared with the photo on your document</p>
                </div>
              </div>

              {/* Camera / Preview / Result states */}
              {faceStep === 'idle' && !selfiePreview && (
                <div className="text-center py-2">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="btn-accent inline-flex items-center gap-2"
                  >
                    <FiCamera size={16} />
                    Capture Selfie
                  </button>
                  <p className="text-xs text-slate-600 mt-2">This confirms you are the document owner</p>
                </div>
              )}

              {faceStep === 'camera' && (
                <div className="space-y-3">
                  <div className="relative rounded-xl overflow-hidden bg-black">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full max-h-72 object-cover"
                    />
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-40 h-40 border-2 border-brand-400 rounded-full opacity-50" />
                    </div>
                  </div>
                  <div className="flex gap-3 justify-center">
                    <button
                      type="button"
                      onClick={capturePhoto}
                      className="btn-accent flex items-center gap-2 px-6"
                    >
                      <FiCamera size={16} />
                      Capture
                    </button>
                    <button
                      type="button"
                      onClick={() => { stopCamera(); setFaceStep('idle'); }}
                      className="btn-secondary"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {faceStep === 'preview' && selfiePreview && (
                <div className="space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="relative flex-shrink-0">
                      <img
                        src={selfiePreview}
                        alt="Selfie preview"
                        className="w-24 h-24 rounded-xl object-cover border-2 border-brand-500/50"
                      />
                      <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-brand-500 rounded-full flex items-center justify-center">
                        <FiCheck size={12} className="text-black" />
                      </div>
                    </div>
                    <div>
                      <p className="text-sm text-white font-semibold">Selfie captured!</p>
                      <p className="text-xs text-slate-500 mt-1">
                        Face match will happen when you click Upload & Verify
                      </p>
                      <div className="flex gap-2 mt-2">
                        <button
                          type="button"
                          onClick={retakePhoto}
                          className="text-xs text-brand-400 hover:text-brand-300"
                        >
                          Retake
                        </button>
                        <button
                          type="button"
                          onClick={handleSkipFaceVerify}
                          className="text-xs text-slate-600 hover:text-slate-400"
                        >
                          Skip
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {faceStep === 'success' && (
                <div className="flex items-center gap-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4">
                  <div className="w-10 h-10 bg-emerald-500/20 rounded-full flex items-center justify-center">
                    <FiCheckCircle className="text-emerald-400" size={20} />
                  </div>
                  <div>
                    <p className="text-sm text-emerald-400 font-bold">Face Verified!</p>
                    {similarityPercent && (
                      <p className="text-xs text-slate-500">Match score: {similarityPercent.toFixed(1)}%</p>
                    )}
                  </div>
                </div>
              )}

              {faceStep === 'failed' && faceError && (
                <div className="flex items-center gap-3 bg-red-500/10 border border-red-500/30 rounded-xl p-4">
                  <div className="w-10 h-10 bg-red-500/20 rounded-full flex items-center justify-center">
                    <FiAlertCircle className="text-red-400" size={20} />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-red-400 font-bold">Verification Failed</p>
                    <p className="text-xs text-slate-500 mt-0.5">{faceError}</p>
                    {similarityPercent && (
                      <p className="text-xs text-slate-600 mt-1">Match score: {similarityPercent.toFixed(1)}% (need 70%+)</p>
                    )}
                    <button
                      type="button"
                      onClick={() => { setFaceStep('idle'); setSelfieFile(null); setSelfiePreview(null); setFaceError(''); }}
                      className="text-xs text-brand-400 hover:text-brand-300 mt-2"
                    >
                      Try Again
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Upload Button */}
          <button
            type="submit"
            disabled={!file || !title || !documentType || uploading}
            className="btn-accent w-full flex items-center justify-center gap-2 py-4 text-base"
          >
            {uploading ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-black border-t-transparent"></div>
                {faceVerifying ? 'Verifying Face...' : 'Securing on Blockchain...'}
                <span className="text-xs opacity-70">{uploadProgress}%</span>
              </>
            ) : (
              <>
                <FiShield size={18} />
                {FACE_VERIFY_TYPES.includes(documentType) && selfieFile
                  ? 'Upload & Verify Identity'
                  : 'Upload & Secure on Polygon'}
                <FiArrowRight size={16} />
              </>
            )}
          </button>

          {/* Progress Bar */}
          {uploading && (
            <div className="relative h-1 bg-dark-700 rounded-full overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-brand-500 to-brand-400 transition-all duration-500"
                style={{ width: `${uploadProgress}%` }}
              ></div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default Upload;
