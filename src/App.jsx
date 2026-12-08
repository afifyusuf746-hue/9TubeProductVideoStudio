import React, { useState, useEffect, useMemo } from 'react';
import {
  Video,
  PlusCircle,
  Play,
  FolderKanban,
  Settings,
  LayoutDashboard,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  ArrowUp,
  ArrowDown,
  Download,
  Volume2,
  FileText,
  RefreshCw,
  Image as ImageIcon,
  Film,
  Info,
  Server,
  ChevronRight,
  Copy,
  Link as LinkIcon,
  Music,
  Subtitles,
  Check
} from 'lucide-react';
import { saveAssetBlob, loadAssetBlob, deleteAssetBlob } from './utils/storage.js';
import {
  AFFILIATE_AND_PRICE_NOTICE_ID,
  AFFILIATE_AND_PRICE_NOTICE_EN,
  INITIAL_DEMO_PROJECT,
  buildFullScriptText,
  computeScriptSignature,
  buildFactualScriptTemplate
} from './utils/scriptTemplate.js';
import { decodeAudioBlob } from './utils/audioMixer.js';
import {
  RESOLUTION_PRESETS,
  buildSynchronizedSubtitles,
  renderProductSpotlightMp4
} from './utils/videoRenderer.js';

const DEFAULT_VOICES = [
  {
    id: 'en-US-AriaNeural',
    provider: 'edge-neural',
    label: 'Aria — US English (Warm & Expressive)',
    accent: 'US English',
    available: true,
    sampleText: "Hello! Welcome to 9Tube Product Video Studio. Let's explore today's featured product."
  },
  {
    id: 'en-US-JennyNeural',
    provider: 'edge-neural',
    label: 'Jenny — US English (Clear & Friendly)',
    accent: 'US English',
    available: true,
    sampleText: 'Hi there! Here is a closer look at the verified product details and current price.'
  },
  {
    id: 'en-US-MichelleNeural',
    provider: 'edge-neural',
    label: 'Michelle — US English (Crisp & Professional)',
    accent: 'US English',
    available: true,
    sampleText: 'Discover the verified display specifications and key product highlights in this spotlight.'
  },
  {
    id: 'en-GB-SoniaNeural',
    provider: 'edge-neural',
    label: 'Sonia — UK English (Polished British)',
    accent: 'UK English',
    available: true,
    sampleText: 'Welcome! Check the product link in the description for current pricing and availability.'
  },
  {
    id: 'en-AU-NatashaNeural',
    provider: 'edge-neural',
    label: 'Natasha — AU English (Bright Australian)',
    accent: 'AU English',
    available: true,
    sampleText: 'Thanks for watching! Please note that pricing and availability may change over time.'
  }
];

function base64ToBlob(base64, mimeType) {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function formatDurationClock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatSrtTimestamp(sec) {
  const totalMs = Math.max(0, Math.round((Number(sec) || 0) * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function buildSrtContent(subtitles = []) {
  return subtitles
    .map((cue, idx) => {
      return `${idx + 1}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text}\n`;
    })
    .join('\n');
}

function sanitizeFileSlug(text) {
  return (
    String(text || 'product_spotlight')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'product_spotlight'
  );
}

function triggerFileDownload(blobOrUrl, filename) {
  const url = blobOrUrl instanceof Blob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
  if (!url) return;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (blobOrUrl instanceof Blob) {
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('create'); // dashboard | create | preview | history | settings
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Server Status & Connected Voices
  const [serviceStatus, setServiceStatus] = useState({
    checked: false,
    geminiConfigured: false,
    voices: DEFAULT_VOICES
  });

  // Persistent Projects State (Metadata in localStorage + Binary Assets in IndexedDB)
  const [projects, setProjects] = useState(() => {
    try {
      const saved = localStorage.getItem('9tube_projects_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((proj) => ({
            ...INITIAL_DEMO_PROJECT,
            ...proj,
            script: { ...INITIAL_DEMO_PROJECT.script, ...(proj.script || {}) },
            metadata: { ...INITIAL_DEMO_PROJECT.metadata, ...(proj.metadata || {}) },
            audioUrl: null,
            audioBlob: null,
            videoUrl: null,
            videoBlob: null
          }));
        }
      }
    } catch {
      // Fallback to demo project
    }
    return [INITIAL_DEMO_PROJECT];
  });

  const [currentProjectId, setCurrentProjectId] = useState(() => {
    try {
      const savedId = localStorage.getItem('9tube_active_project_id_v2');
      if (savedId) return savedId;
    } catch {}
    return INITIAL_DEMO_PROJECT.id;
  });

  // Toast Notification
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const [copiedField, setCopiedField] = useState('');
  const handleCopyText = async (label, value) => {
    try {
      await navigator.clipboard.writeText(String(value || ''));
      setCopiedField(label);
      showToast(`${label} berhasil disalin ke clipboard.`, 'success');
      setTimeout(() => setCopiedField(''), 2000);
    } catch {
      showToast('Gagal menyalin teks secara otomatis.', 'error');
    }
  };

  // Fetch server status & available TTS voices on mount
  useEffect(() => {
    let active = true;
    fetch('/api/status')
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        const availableVoices = Array.isArray(data.voices) && data.voices.length > 0 ? data.voices : DEFAULT_VOICES;
        setServiceStatus({
          checked: true,
          geminiConfigured: Boolean(data.geminiConfigured),
          voices: availableVoices
        });
      })
      .catch(() => {
        if (!active) return;
        setServiceStatus((prev) => ({ ...prev, checked: true }));
      });
    return () => {
      active = false;
    };
  }, []);

  // Hydrate binary blobs (images, narration audio, rendered MP4 video) from IndexedDB
  useEffect(() => {
    let cancelled = false;
    async function hydrateAssets() {
      const hydrated = await Promise.all(
        projects.map(async (proj) => {
          const audioRec = await loadAssetBlob(`audio:${proj.id}`);
          const videoRec = await loadAssetBlob(`video:${proj.id}`);
          const hydratedMedia = await Promise.all(
            (proj.media || []).map(async (item) => {
              if (item.previewUrl) return item;
              const mediaRec = await loadAssetBlob(`media:${item.id}`);
              if (mediaRec?.blob instanceof Blob) {
                return {
                  ...item,
                  previewUrl: URL.createObjectURL(mediaRec.blob)
                };
              }
              return item;
            })
          );

          const nextProj = { ...proj, media: hydratedMedia };
          if (audioRec?.blob instanceof Blob) {
            nextProj.audioBlob = audioRec.blob;
            nextProj.audioUrl = URL.createObjectURL(audioRec.blob);
            nextProj.audioMimeType = audioRec.mimeType || proj.audioMimeType || 'audio/mpeg';
            nextProj.audioExtension = audioRec.extension || proj.audioExtension || 'mp3';
            nextProj.audioDuration = audioRec.duration || proj.audioDuration || 0;
            nextProj.audioScriptHash = audioRec.scriptHash || proj.audioScriptHash || '';
            if (Array.isArray(audioRec.cues) && audioRec.cues.length > 0) {
              nextProj.subtitleCues = audioRec.cues;
            }
          }
          if (videoRec?.blob instanceof Blob) {
            nextProj.videoBlob = videoRec.blob;
            nextProj.videoUrl = URL.createObjectURL(videoRec.blob);
            nextProj.videoMimeType = videoRec.mimeType || proj.videoMimeType || 'video/mp4';
            nextProj.videoExtension = videoRec.extension || proj.videoExtension || 'mp4';
            nextProj.videoResolutionLabel = videoRec.resolutionLabel || proj.videoResolutionLabel || '';
            if (Array.isArray(videoRec.subtitles) && videoRec.subtitles.length > 0) {
              nextProj.subtitleCues = videoRec.subtitles;
            }
          }
          return nextProj;
        })
      );

      if (!cancelled) {
        setProjects(hydrated);
      }
    }
    hydrateAssets();
    // Hydrate once on initial load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist serializable project state to localStorage
  useEffect(() => {
    try {
      const serializable = projects.map((p) => ({
        ...p,
        audioBlob: null,
        audioUrl: null,
        videoBlob: null,
        videoUrl: null,
        media: (p.media || []).map((m) => ({
          id: m.id,
          name: m.name,
          type: m.type,
          mimeType: m.mimeType,
          size: m.size,
          sourceUrl: m.sourceUrl || null,
          dataUrl: m.dataUrl && m.dataUrl.length < 250000 ? m.dataUrl : null
        }))
      }));
      localStorage.setItem('9tube_projects_v2', JSON.stringify(serializable));
    } catch {
      // Safeguard against localStorage quota limits
    }
  }, [projects]);

  useEffect(() => {
    try {
      localStorage.setItem('9tube_active_project_id_v2', currentProjectId);
    } catch {}
  }, [currentProjectId]);

  const currentProject = useMemo(() => {
    return projects.find((p) => p.id === currentProjectId) || projects[0] || INITIAL_DEMO_PROJECT;
  }, [projects, currentProjectId]);

  const updateProjectById = (projectId, updater) => {
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== projectId) return proj;
        const next = typeof updater === 'function' ? updater(proj) : { ...proj, ...updater };
        return { ...next, updatedAt: new Date().toISOString() };
      })
    );
  };

  const updateCurrentProject = (updater) => {
    updateProjectById(currentProject.id, updater);
  };

  const fullScriptText = useMemo(() => buildFullScriptText(currentProject.script), [currentProject.script]);
  const scriptWordCount = useMemo(() => {
    return fullScriptText ? fullScriptText.split(/\s+/).filter(Boolean).length : 0;
  }, [fullScriptText]);
  const estimatedSeconds = useMemo(() => {
    const rate = Number(currentProject.speechRate) || 1.0;
    return Math.round((scriptWordCount / (142 * rate)) * 60 + 2.2);
  }, [scriptWordCount, currentProject.speechRate]);

  const currentSignature = useMemo(() => computeScriptSignature(currentProject), [currentProject]);
  const isAudioUpToDate = Boolean(
    currentProject.audioBlob &&
      currentProject.audioUrl &&
      currentProject.audioScriptHash === currentSignature
  );

  const selectableVoices = useMemo(() => {
    return serviceStatus.voices.filter((v) => v.available);
  }, [serviceStatus.voices]);

  // ============================================================================
  // STEP 2: PRODUCT IMAGE UPLOAD (FILE & URL WITH CLEAR ERROR HANDLING)
  // ============================================================================
  const [mediaErrors, setMediaErrors] = useState([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [isFetchingImageUrl, setIsFetchingImageUrl] = useState(false);

  const handleMediaUpload = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const maxFileSizeMB = 20;
    const newErrors = [];
    const validMediaItems = [];

    for (const file of files) {
      if (!allowedImageTypes.includes(file.type)) {
        newErrors.push(
          `File "${file.name}" tidak didukung (${file.type || 'format tidak dikenal'}). Gunakan gambar JPG, PNG, atau WEBP.`
        );
        continue;
      }

      if (file.size > maxFileSizeMB * 1024 * 1024) {
        newErrors.push(
          `File "${file.name}" melebihi batas ${maxFileSizeMB} MB (${(file.size / (1024 * 1024)).toFixed(1)} MB).`
        );
        continue;
      }

      const mediaId = `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await saveAssetBlob(`media:${mediaId}`, { blob: file, mimeType: file.type });

      const objectUrl = URL.createObjectURL(file);
      validMediaItems.push({
        id: mediaId,
        name: file.name,
        type: 'image',
        mimeType: file.type,
        size: file.size,
        previewUrl: objectUrl,
        dataUrl: null
      });
    }

    setMediaErrors(newErrors);
    if (validMediaItems.length > 0) {
      updateCurrentProject((prev) => ({
        ...prev,
        media: [...(prev.media || []), ...validMediaItems]
      }));
      showToast(`${validMediaItems.length} gambar produk berhasil ditambahkan.`, 'success');
    }
    event.target.value = '';
  };

  const handleAddImageFromUrl = async () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) {
      setMediaErrors(['Masukkan URL gambar produk terlebih dahulu (contoh: https://.../product.jpg).']);
      return;
    }

    setIsFetchingImageUrl(true);
    setMediaErrors([]);

    try {
      const response = await fetch(`/api/image-proxy?url=${encodeURIComponent(trimmed)}`);
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(
          errData?.error ||
            `URL gambar tidak dapat diakses (HTTP ${response.status}). Silakan periksa URL atau unggah file dari perangkat Anda.`
        );
      }

      const blob = await response.blob();
      if (!blob.type.startsWith('image/')) {
        throw new Error('URL tersebut tidak mengembalikan file gambar yang valid.');
      }

      // Verify browser can decode the image cleanly
      const objectUrl = URL.createObjectURL(blob);
      const dimensionsOk = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0);
        img.onerror = () => resolve(false);
        img.src = objectUrl;
      });

      if (!dimensionsOk) {
        URL.revokeObjectURL(objectUrl);
        throw new Error(
          'Gambar dari URL gagal didekode oleh browser (format rusak atau tidak didukung). Gunakan JPG, PNG, atau WEBP.'
        );
      }

      const mediaId = `media-url-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await saveAssetBlob(`media:${mediaId}`, { blob, mimeType: blob.type });

      let urlLabel = 'gambar-url';
      try {
        const u = new URL(trimmed);
        urlLabel = u.pathname.split('/').filter(Boolean).pop() || u.hostname;
      } catch {}

      updateCurrentProject((prev) => ({
        ...prev,
        media: [
          ...(prev.media || []),
          {
            id: mediaId,
            name: urlLabel,
            type: 'image',
            mimeType: blob.type,
            size: blob.size,
            sourceUrl: trimmed,
            previewUrl: objectUrl,
            dataUrl: null
          }
        ]
      }));

      setImageUrlInput('');
      showToast('Gambar produk dari URL berhasil dimuat dan diverifikasi.', 'success');
    } catch (err) {
      setMediaErrors([err.message || 'Gagal mengambil gambar dari URL tersebut.']);
    } finally {
      setIsFetchingImageUrl(false);
    }
  };

  const moveMedia = (index, direction) => {
    const list = currentProject.media || [];
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= list.length) return;
    const updated = [...list];
    const [removed] = updated.splice(index, 1);
    updated.splice(newIndex, 0, removed);
    updateCurrentProject({ media: updated });
  };

  const removeMedia = async (id) => {
    await deleteAssetBlob(`media:${id}`);
    updateCurrentProject((prev) => ({
      ...prev,
      media: (prev.media || []).filter((m) => m.id !== id)
    }));
  };

  // ============================================================================
  // STEP 3: ENGLISH PROMO SCRIPT (ISOLATED GEMINI AI + MANUAL / TEMPLATE FLOW)
  // ============================================================================
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [scriptNotice, setScriptNotice] = useState(null); // { type: 'error' | 'warning', message }

  const handleGenerateScriptAI = async () => {
    if (!currentProject.productName.trim() || !currentProject.specifications.trim()) {
      setScriptNotice({
        type: 'error',
        message: 'Nama produk dan detail/spesifikasi produk wajib diisi terlebih dahulu.'
      });
      return;
    }

    setIsGeneratingScript(true);
    setScriptNotice(null);

    try {
      const res = await fetch('/api/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName: currentProject.productName,
          specifications: currentProject.specifications,
          price: currentProject.price,
          currency: currentProject.currency,
          affiliateLink: currentProject.affiliateLink,
          promotion: currentProject.promotion,
          duration: currentProject.duration
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setScriptNotice({
          type: 'warning',
          message:
            data?.error ||
            'Pembuatan naskah AI sedang tidak tersedia saat ini. Anda tetap dapat mengedit naskah secara manual, membuat audio narasi TTS, dan merender video MP4.'
        });
        return;
      }

      updateCurrentProject((prev) => ({
        ...prev,
        script: {
          intro: data.script.intro,
          body: data.script.body,
          cta: data.script.cta,
          outro: data.script.outro
        },
        metadata: {
          ...prev.metadata,
          title: data.metadata.title || prev.metadata.title,
          description: data.metadata.description || prev.metadata.description,
          tags: data.metadata.tags || prev.metadata.tags,
          thumbnailText: data.metadata.thumbnailText || prev.metadata.thumbnailText
        }
      }));

      showToast('Naskah promosi bahasa Inggris berhasil dibuat dengan Gemini AI.', 'success');
    } catch {
      setScriptNotice({
        type: 'warning',
        message:
          'Layanan pembuatan naskah AI sedang tidak dapat dijangkau. Silakan tulis/edit naskah secara manual atau klik "Susun Draf Faktual (Tanpa AI)", lalu lanjutkan pembuatan suara & video.'
      });
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleApplyFactualTemplate = () => {
    if (!currentProject.productName.trim()) {
      setScriptNotice({
        type: 'error',
        message: 'Masukkan nama produk terlebih dahulu sebelum menyusun draf faktual.'
      });
      return;
    }
    const drafted = buildFactualScriptTemplate(currentProject);
    updateCurrentProject((prev) => ({
      ...prev,
      script: drafted.script,
      metadata: drafted.metadata
    }));
    showToast('Draf naskah bahasa Inggris disusun dari data produk Anda (tanpa klaim tambahan).', 'info');
  };

  // ============================================================================
  // STEP 4: ENGLISH FEMALE AI VOICEOVER (INDEPENDENT TTS SERVICE)
  // ============================================================================
  const [isPreviewingSample, setIsPreviewingSample] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [ttsError, setTtsError] = useState(null);

  const requestTtsAudio = async ({ text, voiceId, speechRate }) => {
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voiceId, speechRate })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.ok || !data?.audioBase64) {
      throw new Error(data?.error || `Layanan TTS gagal merespons (HTTP ${response.status}).`);
    }
    const blob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/mpeg');
    return {
      blob,
      mimeType: data.mimeType || 'audio/mpeg',
      extension: data.extension || 'mp3',
      cues: Array.isArray(data.cues) ? data.cues : [],
      provider: data.provider
    };
  };

  const handlePreviewVoiceSample = async () => {
    setIsPreviewingSample(true);
    setTtsError(null);
    try {
      const voiceObj =
        selectableVoices.find((v) => v.id === currentProject.voiceName) || selectableVoices[0];
      const sampleText = `${voiceObj.sampleText} Featuring ${
        currentProject.productName || 'your selected product'
      }.`;
      const { blob } = await requestTtsAudio({
        text: sampleText,
        voiceId: voiceObj.id,
        speechRate: currentProject.speechRate
      });
      const sampleUrl = URL.createObjectURL(blob);
      const audio = new Audio(sampleUrl);
      audio.onended = () => URL.revokeObjectURL(sampleUrl);
      await audio.play();
      showToast(`Memutar sampel suara ${voiceObj.label.split('—')[0].trim()}.`, 'info');
    } catch (err) {
      setTtsError(err.message);
    } finally {
      setIsPreviewingSample(false);
    }
  };

  const generateAndStoreNarration = async (targetProject = currentProject) => {
    const fullText = buildFullScriptText(targetProject.script);
    if (!fullText) {
      throw new Error('Naskah bahasa Inggris masih kosong. Silakan isi naskah pada Langkah 3 terlebih dahulu.');
    }

    const signature = computeScriptSignature(targetProject);
    const { blob, mimeType, extension, cues } = await requestTtsAudio({
      text: fullText,
      voiceId: targetProject.voiceName,
      speechRate: targetProject.speechRate
    });

    const decoded = await decodeAudioBlob(blob);
    const syncedSubtitles = buildSynchronizedSubtitles({
      rawCues: cues,
      script: targetProject.script,
      narrationDurationSec: decoded.duration,
      leadInSec: 0.75
    });

    await saveAssetBlob(`audio:${targetProject.id}`, {
      blob,
      mimeType,
      extension,
      duration: decoded.duration,
      scriptHash: signature,
      cues: syncedSubtitles
    });

    const audioUrl = URL.createObjectURL(blob);
    updateProjectById(targetProject.id, {
      audioBlob: blob,
      audioUrl,
      audioMimeType: mimeType,
      audioExtension: extension,
      audioDuration: decoded.duration,
      audioScriptHash: signature,
      subtitleCues: syncedSubtitles
    });

    return {
      blob,
      audioUrl,
      mimeType,
      extension,
      duration: decoded.duration,
      cues
    };
  };

  const handleGenerateNarrationClick = async () => {
    setIsGeneratingAudio(true);
    setTtsError(null);
    try {
      const result = await generateAndStoreNarration(currentProject);
      showToast(
        `Audio narasi selesai dibuat (${formatDurationClock(result.duration)}). Silakan putar pratinjau atau lanjut render MP4.`,
        'success'
      );
    } catch (err) {
      setTtsError(err.message || 'Gagal membuat audio narasi.');
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  // ============================================================================
  // STEP 5: RENDER COMPLETE 16:9 MP4 VIDEO (ISOLATED FROM GEMINI SCRIPT ERRORS)
  // ============================================================================
  const [isRenderingVideo, setIsRenderingVideo] = useState(false);
  const [renderProgress, setRenderProgress] = useState({ step: '', percent: 0 });
  const [renderError, setRenderError] = useState(null);

  const handleRenderMp4Video = async () => {
    const projectSnapshot = currentProject;
    const textCheck = buildFullScriptText(projectSnapshot.script);
    if (!textCheck) {
      setRenderError('Naskah masih kosong. Silakan isi atau edit naskah bahasa Inggris pada Langkah 3.');
      return;
    }

    setIsRenderingVideo(true);
    setRenderError(null);
    setRenderProgress({ step: 'Memeriksa kesiapan audio narasi bahasa Inggris...', percent: 5 });
    updateProjectById(projectSnapshot.id, { status: 'Generating', errorLog: null });

    try {
      let audioBlobToUse = projectSnapshot.audioBlob;
      let rawCuesToUse = [];

      if (!isAudioUpToDate || !audioBlobToUse) {
        setRenderProgress({
          step: 'Membuat narasi suara AI perempuan bahasa Inggris via server TTS...',
          percent: 8
        });
        const generatedAudio = await generateAndStoreNarration(projectSnapshot);
        audioBlobToUse = generatedAudio.blob;
        rawCuesToUse = generatedAudio.cues;
      }

      const rendered = await renderProductSpotlightMp4({
        project: projectSnapshot,
        audioBlob: audioBlobToUse,
        rawCues: rawCuesToUse,
        onProgress: (prog) => setRenderProgress(prog)
      });

      await saveAssetBlob(`video:${projectSnapshot.id}`, {
        blob: rendered.videoBlob,
        mimeType: rendered.mimeType,
        extension: rendered.extension,
        resolutionLabel: rendered.resolutionLabel,
        subtitles: rendered.subtitles
      });

      const videoUrl = URL.createObjectURL(rendered.videoBlob);

      updateProjectById(projectSnapshot.id, {
        status: 'Ready',
        videoBlob: rendered.videoBlob,
        videoUrl,
        videoMimeType: rendered.mimeType,
        videoExtension: rendered.extension,
        videoResolutionLabel: rendered.resolutionLabel,
        subtitleCues: rendered.subtitles,
        errorLog: null
      });

      if (rendered.downgradedNotice) {
        showToast(rendered.downgradedNotice, 'info');
      } else {
        showToast('Video MP4 lengkap dengan suara narator & subtitle berhasil dirender!', 'success');
      }
      setActiveTab('preview');
    } catch (err) {
      const message = err?.message || 'Terjadi kesalahan saat merender video MP4.';
      setRenderError(message);
      updateProjectById(projectSnapshot.id, { status: 'Failed', errorLog: message });
    } finally {
      setIsRenderingVideo(false);
    }
  };

  // ============================================================================
  // PROJECT MANAGEMENT HELPERS
  // ============================================================================
  const handleCreateNewProject = () => {
    const newProj = {
      ...INITIAL_DEMO_PROJECT,
      id: `proj-${Date.now()}`,
      status: 'Draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      productName: '',
      specifications: '',
      price: '',
      currency: 'USD',
      affiliateLink: '',
      promotion: '',
      duration: 105,
      aspectRatio: '16:9',
      resolution: '1080p',
      voiceName: selectableVoices[0]?.id || 'en-US-AriaNeural',
      speechRate: 0.95,
      bgMusicEnabled: true,
      bgMusicVolume: 0.08,
      media: [],
      script: {
        intro: '',
        body: '',
        cta: 'Please note that pricing and availability may change at any time. Check the product link in the description for current listing details. Links may be affiliate links.',
        outro: 'Thank you for watching this product spotlight.'
      },
      metadata: {
        title: '',
        description: `Notice: ${AFFILIATE_AND_PRICE_NOTICE_EN}`,
        tags: '',
        thumbnailText: '',
        disclosure: AFFILIATE_AND_PRICE_NOTICE_EN
      },
      subtitleCues: [],
      audioUrl: null,
      audioBlob: null,
      audioDuration: 0,
      audioScriptHash: '',
      videoUrl: null,
      videoBlob: null,
      videoResolutionLabel: '',
      errorLog: null
    };
    setProjects((prev) => [newProj, ...prev]);
    setCurrentProjectId(newProj.id);
    setActiveTab('create');
    showToast('Proyek baru berhasil dibuat.', 'info');
  };

  const handleResetDemoAynThor = async () => {
    await deleteAssetBlob(`audio:${INITIAL_DEMO_PROJECT.id}`);
    await deleteAssetBlob(`video:${INITIAL_DEMO_PROJECT.id}`);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === INITIAL_DEMO_PROJECT.id);
      if (exists) {
        return prev.map((p) => (p.id === INITIAL_DEMO_PROJECT.id ? { ...INITIAL_DEMO_PROJECT } : p));
      }
      return [{ ...INITIAL_DEMO_PROJECT }, ...prev];
    });
    setCurrentProjectId(INITIAL_DEMO_PROJECT.id);
    setActiveTab('create');
    showToast('Data contoh AYN Thor berhasil dimuat.', 'success');
  };

  const handleDuplicateProject = (proj) => {
    const copy = {
      ...proj,
      id: `proj-${Date.now()}`,
      status: 'Draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      productName: `${proj.productName || 'Proyek'} (Salinan)`,
      audioBlob: null,
      audioUrl: null,
      audioScriptHash: '',
      videoBlob: null,
      videoUrl: null,
      errorLog: null
    };
    setProjects((prev) => [copy, ...prev]);
    setCurrentProjectId(copy.id);
    setActiveTab('create');
    showToast('Proyek berhasil diduplikasi.', 'success');
  };

  const handleDeleteProject = async (id) => {
    if (projects.length <= 1) {
      showToast('Minimal harus ada satu proyek tersimpan.', 'error');
      return;
    }
    const target = projects.find((p) => p.id === id);
    await deleteAssetBlob(`audio:${id}`);
    await deleteAssetBlob(`video:${id}`);
    for (const m of target?.media || []) {
      await deleteAssetBlob(`media:${m.id}`);
    }
    const remaining = projects.filter((p) => p.id !== id);
    setProjects(remaining);
    if (currentProjectId === id) {
      setCurrentProjectId(remaining[0].id);
    }
    showToast('Proyek dihapus.', 'info');
  };

  const getStatusBadge = (status) => {
    const styles = {
      Draft: 'bg-slate-800 text-slate-300 border-slate-700',
      Generating: 'bg-purple-950/80 text-purple-300 border-purple-700 animate-pulse',
      Ready: 'bg-emerald-950/80 text-emerald-300 border-emerald-700',
      Failed: 'bg-rose-950/80 text-rose-300 border-rose-700'
    };
    const labels = {
      Draft: 'Draft',
      Generating: 'Merender...',
      Ready: 'Siap Unduh MP4',
      Failed: 'Perlu Perhatian'
    };
    return (
      <span className={`px-2.5 py-1 text-xs font-semibold rounded-full border ${styles[status] || styles.Draft}`}>
        {labels[status] || status}
      </span>
    );
  };

  const navItems = [
    { id: 'dashboard', label: 'Dasbor', icon: LayoutDashboard },
    { id: 'create', label: 'Buat Video MP4', icon: PlusCircle },
    { id: 'preview', label: 'Pratinjau & Download MP4', icon: Play },
    { id: 'history', label: 'Proyek Tersimpan', icon: FolderKanban },
    { id: 'settings', label: 'Status Layanan & Vercel', icon: Settings }
  ];

  const slugName = sanitizeFileSlug(currentProject.productName);

  return (
    <div className="min-h-screen bg-[#070a17] text-slate-100 flex flex-col md:flex-row font-sans selection:bg-purple-600 selection:text-white">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border backdrop-blur-md transition-all max-w-md ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-700 text-rose-100'
              : toast.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-700 text-emerald-100'
              : 'bg-slate-900/95 border-purple-600 text-slate-100'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          ) : toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          ) : (
            <Info className="w-5 h-5 text-purple-400 shrink-0" />
          )}
          <span className="text-sm font-medium">{toast.message}</span>
        </div>
      )}

      {/* Mobile Header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-[#0b1024] border-b border-slate-800/80 sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-700 flex items-center justify-center shadow-lg shadow-purple-900/40">
            <Video className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight text-white">9Tube Studio</h1>
            <p className="text-[11px] text-purple-300">Product Spotlight MP4 Maker</p>
          </div>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="px-3 py-2 rounded-lg bg-slate-800/80 text-slate-200 text-sm font-medium border border-slate-700"
        >
          {mobileMenuOpen ? 'Tutup' : 'Menu'}
        </button>
      </div>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'block' : 'hidden'
        } md:flex md:w-72 md:flex-col md:fixed md:inset-y-0 bg-[#0b1024] border-r border-slate-800/80 z-20`}
      >
        <div className="hidden md:flex items-center gap-3 px-6 py-6 border-b border-slate-800/80">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-700 flex items-center justify-center shadow-lg shadow-purple-900/50">
            <Video className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg tracking-tight text-white leading-tight">9Tube Studio</h1>
            <p className="text-xs text-purple-400 font-medium">16:9 Product Video & MP4</p>
          </div>
        </div>

        {/* Active Project Selector */}
        <div className="px-4 pt-4 pb-2">
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5 px-1">
            Proyek Aktif
          </label>
          <select
            value={currentProject.id}
            onChange={(e) => setCurrentProjectId(e.target.value)}
            className="w-full bg-[#111833] border border-slate-700/80 rounded-xl px-3 py-2.5 text-sm text-white font-medium focus:outline-none focus:border-purple-500"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.productName || 'Proyek Tanpa Nama'} ({p.status})
              </option>
            ))}
          </select>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold transition-all ${
                  isActive
                    ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-900/40'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-white' : 'text-purple-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Service Readiness Card (No Google Login Required) */}
        <div className="p-4 m-3 rounded-xl bg-[#111833] border border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">TTS Suara AI Inggris</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400" /> Aktif
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Gemini Script AI</span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                serviceStatus.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  serviceStatus.geminiConfigured ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {serviceStatus.geminiConfigured ? 'Terkonfigurasi' : 'Mode Manual'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800">
            Tanpa login Google / OAuth. Render & unduh MP4 langsung siap digunakan.
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:pl-72">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {/* Mandatory Affiliate & Price Change Notice Banner */}
          <div className="rounded-xl bg-[#101735] border border-purple-800/40 px-4 py-3 flex items-start gap-3 text-xs text-slate-300">
            <Info className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-purple-200">{AFFILIATE_AND_PRICE_NOTICE_ID}</span>
            </div>
          </div>

          {/* ==================================================================
              PAGE 1: DASHBOARD
             ================================================================== */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-gradient-to-r from-[#111833] to-[#1a1336] p-6 rounded-2xl border border-purple-900/40 shadow-xl">
                <div>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-purple-950 text-purple-300 border border-purple-700/60 mb-3">
                    <Sparkles className="w-3.5 h-3.5" /> 9Tube Product Video Studio
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">
                    Studio Pembuat Video Promosi Produk MP4 (16:9)
                  </h2>
                  <p className="text-slate-300 text-sm sm:text-base mt-1.5 max-w-2xl">
                    Susun naskah promosi bahasa Inggris berdasarkan fakta produk, buat narasi suara AI perempuan, tambahkan subtitle tersinkron & musik latar lembut, lalu unduh file MP4 siap unggah manual ke YouTube.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <button
                    onClick={handleCreateNewProject}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-sm shadow-lg shadow-purple-900/50 transition"
                  >
                    <PlusCircle className="w-5 h-5" />
                    Proyek Baru
                  </button>
                  <button
                    onClick={handleResetDemoAynThor}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm border border-slate-700 transition"
                  >
                    Muat Contoh AYN Thor
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-[#0e142b] p-5 rounded-2xl border border-slate-800">
                  <p className="text-xs font-semibold text-slate-400 uppercase">Total Proyek</p>
                  <p className="text-3xl font-bold text-white mt-2">{projects.length}</p>
                  <p className="text-xs text-slate-400 mt-1">Tersimpan di browser (IndexedDB)</p>
                </div>
                <div className="bg-[#0e142b] p-5 rounded-2xl border border-slate-800">
                  <p className="text-xs font-semibold text-slate-400 uppercase">Video MP4 Siap Unduh</p>
                  <p className="text-3xl font-bold text-emerald-400 mt-2">
                    {projects.filter((p) => p.status === 'Ready').length}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">Format 16:9 H.264 / AAC</p>
                </div>
                <div className="bg-[#0e142b] p-5 rounded-2xl border border-slate-800">
                  <p className="text-xs font-semibold text-slate-400 uppercase">Suara AI Terhubung</p>
                  <p className="text-3xl font-bold text-purple-400 mt-2">{selectableVoices.length}</p>
                  <p className="text-xs text-slate-400 mt-1">Suara narator perempuan Inggris</p>
                </div>
              </div>

              {/* Active Project Summary Card */}
              <div className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-lg font-bold text-white">Proyek Aktif</h3>
                      {getStatusBadge(currentProject.status)}
                    </div>
                    <p className="text-sm text-slate-300 mt-1">
                      {currentProject.productName || 'Belum ada nama produk'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      onClick={() => setActiveTab('create')}
                      className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold transition"
                    >
                      Buka Editor & Render
                    </button>
                    {currentProject.videoUrl && (
                      <button
                        onClick={() => setActiveTab('preview')}
                        className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold transition"
                      >
                        Pratinjau & Download MP4
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 text-sm">
                  <div className="bg-[#131b38] p-4 rounded-xl border border-slate-800/80">
                    <span className="text-xs text-slate-400 block">Detail Produk</span>
                    <span className="text-slate-100 font-medium mt-1 block">
                      {currentProject.specifications || '-'}
                    </span>
                  </div>
                  <div className="bg-[#131b38] p-4 rounded-xl border border-slate-800/80">
                    <span className="text-xs text-slate-400 block">Harga & Pengaturan Video</span>
                    <span className="text-slate-100 font-medium mt-1 block">
                      {currentProject.currency} {currentProject.price || '-'} • {currentProject.aspectRatio} ({currentProject.resolution || '1080p'})
                    </span>
                  </div>
                  <div className="bg-[#131b38] p-4 rounded-xl border border-slate-800/80">
                    <span className="text-xs text-slate-400 block">Tautan Produk / Affiliate</span>
                    <span className="text-purple-300 font-medium mt-1 block truncate">
                      {currentProject.affiliateLink || '-'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================================================================
              PAGE 2: CREATE VIDEO WORKFLOW (STEPS 1 - 5)
             ================================================================== */}
          {activeTab === 'create' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold text-white">Buat Video Promosi Produk (MP4)</h2>
                  <p className="text-sm text-slate-400">
                    Isi detail produk yang diketahui, atur naskah bahasa Inggris, buat pratinjau suara AI perempuan, lalu render ke MP4 16:9.
                  </p>
                </div>
                {getStatusBadge(currentProject.status)}
              </div>

              {/* STEP 1: PRODUCT DATA & VIDEO SETTINGS */}
              <section className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-purple-600 text-white font-bold text-sm flex items-center justify-center">
                      1
                    </span>
                    <h3 className="text-lg font-bold text-white">Data Produk & Pengaturan Video</h3>
                  </div>
                  <span className="text-xs text-slate-400">Gunakan fakta produk yang valid saja</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Nama Produk <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={currentProject.productName}
                      onChange={(e) => updateCurrentProject({ productName: e.target.value })}
                      placeholder="Contoh: AYN Thor Android Handheld Dual Screen Clamshell"
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Detail / Spesifikasi Produk yang Diketahui <span className="text-rose-400">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={currentProject.specifications}
                      onChange={(e) => updateCurrentProject({ specifications: e.target.value })}
                      placeholder="Contoh: 6-inch AMOLED screen, 1080p"
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                    <p className="text-xs text-slate-400 mt-1">
                      Masukkan hanya spesifikasi yang benar-benar diketahui. Jangan mengarang performa, ulasan pengguna, atau klaim lain.
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-sm font-semibold text-slate-200 mb-1.5">Mata Uang</label>
                      <select
                        value={currentProject.currency}
                        onChange={(e) => updateCurrentProject({ currency: e.target.value })}
                        className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                      >
                        <option value="USD">USD</option>
                        <option value="IDR">IDR</option>
                        <option value="EUR">EUR</option>
                        <option value="SGD">SGD</option>
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-semibold text-slate-200 mb-1.5">Harga Tercantum</label>
                      <input
                        type="text"
                        value={currentProject.price}
                        onChange={(e) => updateCurrentProject({ price: e.target.value })}
                        placeholder="359.48"
                        className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Catatan Promo Opsional
                    </label>
                    <input
                      type="text"
                      value={currentProject.promotion}
                      onChange={(e) => updateCurrentProject({ promotion: e.target.value })}
                      placeholder="Kosongkan jika tidak ada promo"
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Tautan Produk / Affiliate Link
                    </label>
                    <input
                      type="url"
                      value={currentProject.affiliateLink}
                      onChange={(e) => updateCurrentProject({ affiliateLink: e.target.value })}
                      placeholder="https://s.click.aliexpress.com/e/_c30DjTNX"
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-4 py-3 text-sm text-purple-300 focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  {/* Aspect Ratio */}
                  <div>
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">Rasio Video</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: '16:9', label: '16:9 Lanskap (Utama)' },
                        { id: '9:16', label: '9:16 Vertikal (Opsional)' }
                      ].map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => updateCurrentProject({ aspectRatio: fmt.id })}
                          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold border transition ${
                            currentProject.aspectRatio === fmt.id
                              ? 'bg-purple-600 border-purple-500 text-white'
                              : 'bg-[#131b38] border-slate-700 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Resolution with Lower-Quality Fallback Option */}
                  <div>
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">Resolusi Render MP4</label>
                    <select
                      value={currentProject.resolution || '1080p'}
                      onChange={(e) => updateCurrentProject({ resolution: e.target.value })}
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-500"
                    >
                      {Object.entries(RESOLUTION_PRESETS).map(([key, val]) => (
                        <option key={key} value={key}>
                          {val.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Target Duration */}
                  <div className="md:col-span-2">
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Durasi Sasaran Naskah (Menyesuaikan Panjang Audio Narasi)
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { sec: 90, label: '90 Detik (Spotlight)' },
                        { sec: 105, label: '105 Detik (Rekomendasi)' },
                        { sec: 120, label: '120 Detik (Lengkap)' },
                        { sec: 60, label: '60 Detik (Ringkas)' }
                      ].map((opt) => (
                        <button
                          key={opt.sec}
                          type="button"
                          onClick={() => updateCurrentProject({ duration: opt.sec })}
                          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold border transition ${
                            currentProject.duration === opt.sec
                              ? 'bg-purple-600 border-purple-500 text-white'
                              : 'bg-[#131b38] border-slate-700 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* STEP 2: PRODUCT IMAGES (FILE UPLOAD + IMAGE URL WITH ERROR REPORTING) */}
              <section className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-purple-600 text-white font-bold text-sm flex items-center justify-center">
                      2
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-white">Gambar Produk</h3>
                      <p className="text-xs text-slate-400">
                        Unggah gambar produk sendiri atau ambil dari URL gambar langsung. Aplikasi tidak pernah memakai foto stok acak yang tidak sesuai produk.
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 shrink-0">JPG, PNG, WEBP (Maks 20 MB)</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Device File Upload */}
                  <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-700 hover:border-purple-500 rounded-2xl p-5 bg-[#131b38]/60 cursor-pointer transition text-center">
                    <ImageIcon className="w-7 h-7 text-purple-400 mb-2" />
                    <span className="text-sm font-semibold text-white">
                      Unggah Gambar Produk dari Perangkat
                    </span>
                    <span className="text-xs text-slate-400 mt-1">
                      Klik untuk memilih satu atau beberapa foto produk resmi
                    </span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleMediaUpload}
                      className="hidden"
                    />
                  </label>

                  {/* Add Image by Direct URL */}
                  <div className="border border-slate-700/80 rounded-2xl p-5 bg-[#131b38]/60 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                        <LinkIcon className="w-4 h-4 text-purple-400" />
                        Tambah Gambar dari URL
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        Tempel URL gambar langsung (berakhiran .jpg, .png, atau .webp). Jika URL tidak dapat diakses, pesan error akan ditampilkan dengan jelas.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={imageUrlInput}
                        onChange={(e) => setImageUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddImageFromUrl();
                          }
                        }}
                        placeholder="https://contoh.com/foto-produk.jpg"
                        className="flex-1 bg-[#0b1024] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-purple-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddImageFromUrl}
                        disabled={isFetchingImageUrl}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shrink-0 transition"
                      >
                        {isFetchingImageUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                        {isFetchingImageUrl ? 'Memuat...' : 'Ambil URL'}
                      </button>
                    </div>
                  </div>
                </div>

                {mediaErrors.length > 0 && (
                  <div className="bg-rose-950/75 border border-rose-700 rounded-xl p-4 space-y-1">
                    <p className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      Gambar Tidak Dapat Dimuat:
                    </p>
                    {mediaErrors.map((err, i) => (
                      <p key={i} className="text-xs text-rose-100">
                        • {err}
                      </p>
                    ))}
                  </div>
                )}

                {(!currentProject.media || currentProject.media.length === 0) ? (
                  <p className="text-xs text-slate-400 bg-[#131b38]/50 border border-slate-800 rounded-xl px-4 py-3">
                    Belum ada foto produk yang diunggah. Jika dibiarkan kosong, video akan menampilkan kartu tipografi bersih berisi nama produk & spesifikasi resmi Anda (tanpa gambar produk lain yang tidak relevan).
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                    {currentProject.media.map((item, idx) => (
                      <div
                        key={item.id}
                        className="bg-[#131b38] border border-slate-700 rounded-xl overflow-hidden flex flex-col"
                      >
                        <div className="h-36 bg-slate-950 relative flex items-center justify-center">
                          {item.previewUrl || item.dataUrl ? (
                            <img
                              src={item.previewUrl || item.dataUrl}
                              alt={item.name}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-8 h-8 text-slate-600" />
                          )}
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[11px] font-bold text-white">
                            Slide #{idx + 1}
                          </span>
                        </div>
                        <div className="p-3 flex items-center justify-between gap-2">
                          <span className="text-xs text-slate-300 truncate" title={item.name}>
                            {item.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveMedia(idx, -1)}
                              disabled={idx === 0}
                              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200"
                              title="Geser Naik"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveMedia(idx, 1)}
                              disabled={idx === currentProject.media.length - 1}
                              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-200"
                              title="Geser Turun"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeMedia(item.id)}
                              className="p-1.5 rounded bg-rose-950 hover:bg-rose-800 text-rose-300"
                              title="Hapus Gambar"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* STEP 3: ENGLISH SCRIPT EDITOR (GEMINI AI OR MANUAL EDITING) */}
              <section className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-purple-600 text-white font-bold text-sm flex items-center justify-center">
                      3
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-white">Naskah Promosi Bahasa Inggris (Dapat Diedit)</h3>
                      <p className="text-xs text-slate-400">
                        Total saat ini: <strong className="text-purple-300">{scriptWordCount} kata</strong> (~
                        {formatDurationClock(estimatedSeconds)} estimasi durasi baca). Edit bebas sebelum membuat suara.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleApplyFactualTemplate}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-semibold border border-slate-700 transition"
                    >
                      <FileText className="w-4 h-4 text-purple-400" />
                      Susun Draf Faktual (Tanpa AI)
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerateScriptAI}
                      disabled={isGeneratingScript}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold transition"
                    >
                      {isGeneratingScript ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      {isGeneratingScript ? 'Menghubungi Gemini...' : 'Generate Naskah AI (Gemini)'}
                    </button>
                  </div>
                </div>

                {scriptNotice && (
                  <div
                    className={`p-4 rounded-xl border text-sm flex items-start gap-3 ${
                      scriptNotice.type === 'error'
                        ? 'bg-rose-950/80 border-rose-700 text-rose-100'
                        : 'bg-amber-950/75 border-amber-700/80 text-amber-100'
                    }`}
                  >
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
                    <div className="space-y-1">
                      <p className="font-bold text-xs uppercase tracking-wide">
                        Status Pembuatan Naskah AI
                      </p>
                      <p className="text-xs sm:text-sm leading-relaxed">{scriptNotice.message}</p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase text-purple-300 mb-1">
                      1. Pembuka / Intro (English)
                    </label>
                    <textarea
                      rows={3}
                      value={currentProject.script.intro}
                      onChange={(e) =>
                        updateCurrentProject((p) => ({
                          ...p,
                          script: { ...p.script, intro: e.target.value }
                        }))
                      }
                      placeholder="Welcome to today's product spotlight..."
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase text-purple-300 mb-1">
                      4. Penutup / Outro (English)
                    </label>
                    <textarea
                      rows={3}
                      value={currentProject.script.outro}
                      onChange={(e) =>
                        updateCurrentProject((p) => ({
                          ...p,
                          script: { ...p.script, outro: e.target.value }
                        }))
                      }
                      placeholder="Thank you for watching..."
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold uppercase text-purple-300 mb-1">
                      2. Isi Utama / Fakta Produk & Harga (English)
                    </label>
                    <textarea
                      rows={5}
                      value={currentProject.script.body}
                      onChange={(e) =>
                        updateCurrentProject((p) => ({
                          ...p,
                          script: { ...p.script, body: e.target.value }
                        }))
                      }
                      placeholder="Describe only the verified specifications and listed price in English..."
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold uppercase text-purple-300 mb-1">
                      3. Call to Action & Pemberitahuan Harga / Affiliate (English)
                    </label>
                    <textarea
                      rows={3}
                      value={currentProject.script.cta}
                      onChange={(e) =>
                        updateCurrentProject((p) => ({
                          ...p,
                          script: { ...p.script, cta: e.target.value }
                        }))
                      }
                      placeholder="Please keep in mind that pricing and availability may change..."
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>
                </div>
              </section>

              {/* STEP 4: ENGLISH FEMALE AI NARRATION & AUDIO PREVIEW/DOWNLOAD */}
              <section className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-purple-600 text-white font-bold text-sm flex items-center justify-center">
                      4
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-white">Suara Narator AI Perempuan (Bahasa Inggris)</h3>
                      <p className="text-xs text-slate-400">
                        Pilih suara AI perempuan dari layanan TTS yang terhubung, dengarkan pratinjau, atau unduh file audio narasi.
                      </p>
                    </div>
                  </div>
                  {isAudioUpToDate ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" /> Audio Sinkron ({formatDurationClock(currentProject.audioDuration)})
                    </span>
                  ) : currentProject.audioUrl ? (
                    <span className="text-xs font-semibold text-amber-300">
                      Naskah/suara berubah — klik Buat Ulang Audio
                    </span>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                  <div className="md:col-span-6">
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Pilihan Suara AI Perempuan (Terhubung)
                    </label>
                    <select
                      value={currentProject.voiceName}
                      onChange={(e) => updateCurrentProject({ voiceName: e.target.value })}
                      className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                    >
                      {selectableVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-sm font-semibold text-slate-200 mb-1.5">
                      Kecepatan Bicara: <span className="text-purple-400">{currentProject.speechRate}x</span>
                    </label>
                    <input
                      type="range"
                      min="0.85"
                      max="1.2"
                      step="0.05"
                      value={currentProject.speechRate}
                      onChange={(e) => updateCurrentProject({ speechRate: parseFloat(e.target.value) })}
                      className="w-full accent-purple-600 h-2 bg-slate-700 rounded-lg cursor-pointer"
                    />
                    <div className="flex justify-between text-[11px] text-slate-400 mt-1">
                      <span>0.85x (Tenang)</span>
                      <span>1.0x</span>
                      <span>1.2x</span>
                    </div>
                  </div>

                  <div className="md:col-span-3">
                    <button
                      type="button"
                      onClick={handlePreviewVoiceSample}
                      disabled={isPreviewingSample}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-sm font-semibold border border-slate-700 transition"
                    >
                      {isPreviewingSample ? (
                        <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-purple-400" />
                      )}
                      Tes Sampel Suara
                    </button>
                  </div>
                </div>

                {ttsError && (
                  <div className="p-4 rounded-xl bg-rose-950/80 border border-rose-700 text-rose-100 text-sm flex items-start gap-2.5">
                    <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-xs uppercase">Layanan TTS Mengalami Kendala</p>
                      <p className="text-xs sm:text-sm mt-0.5">{ttsError}</p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleGenerateNarrationClick}
                    disabled={isGeneratingAudio || !fullScriptText}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-sm font-bold shadow-lg shadow-purple-900/40 transition"
                  >
                    {isGeneratingAudio ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4" />
                    )}
                    {isGeneratingAudio
                      ? 'Membuat Audio Narasi...'
                      : currentProject.audioUrl
                      ? 'Buat Ulang Audio Narasi'
                      : 'Buat Audio Narasi Penuh'}
                  </button>

                  {currentProject.audioUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownload(
                          currentProject.audioBlob || currentProject.audioUrl,
                          `${slugName}_narration.${currentProject.audioExtension || 'mp3'}`
                        )
                      }
                      className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold border border-slate-700 transition"
                    >
                      <Download className="w-4 h-4 text-purple-400" />
                      Download Audio ({(currentProject.audioExtension || 'mp3').toUpperCase()})
                    </button>
                  )}
                </div>

                {currentProject.audioUrl && (
                  <div className="bg-[#131b38] p-4 rounded-xl border border-slate-700/80 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span className="font-semibold text-purple-300">
                        Pratinjau Audio Narasi ({formatDurationClock(currentProject.audioDuration)})
                      </span>
                      <span>{currentProject.subtitleCues?.length || 0} segmen subtitle tersinkron</span>
                    </div>
                    <audio src={currentProject.audioUrl} controls className="w-full h-10" />
                  </div>
                )}
              </section>

              {/* STEP 5: BACKGROUND MUSIC & MP4 VIDEO RENDERING */}
              <section className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-5">
                <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
                  <span className="w-7 h-7 rounded-lg bg-purple-600 text-white font-bold text-sm flex items-center justify-center">
                    5
                  </span>
                  <div>
                    <h3 className="text-lg font-bold text-white">Musik Latar Lembut, Subtitle & Render MP4</h3>
                    <p className="text-xs text-slate-400">
                      Menggabungkan visual spotlight 16:9, subtitle bahasa Inggris tersinkron, narasi AI perempuan, dan musik latar pelan menjadi file MP4.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#131b38] p-4 rounded-xl border border-slate-800">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentProject.bgMusicEnabled !== false}
                      onChange={(e) => updateCurrentProject({ bgMusicEnabled: e.target.checked })}
                      className="w-5 h-5 accent-purple-600 rounded"
                    />
                    <div>
                      <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                        <Music className="w-4 h-4 text-purple-400" />
                        Aktifkan Musik Latar Ambient Lembut
                      </span>
                      <span className="text-xs text-slate-400 block">
                        Difilter frekuensi rendah agar tidak pernah menutupi kejernihan suara narator.
                      </span>
                    </div>
                  </label>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Volume Musik Latar:{' '}
                      <span className="text-purple-300">
                        {Math.round((currentProject.bgMusicVolume ?? 0.08) * 100)}% (Pelan & Aman)
                      </span>
                    </label>
                    <input
                      type="range"
                      min="0.03"
                      max="0.18"
                      step="0.01"
                      disabled={currentProject.bgMusicEnabled === false}
                      value={currentProject.bgMusicVolume ?? 0.08}
                      onChange={(e) => updateCurrentProject({ bgMusicVolume: parseFloat(e.target.value) })}
                      className="w-full accent-purple-600 h-2 bg-slate-700 rounded-lg cursor-pointer disabled:opacity-40"
                    />
                  </div>
                </div>

                {renderError && (
                  <div className="p-4 rounded-xl bg-rose-950/80 border border-rose-700 text-rose-100 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-xs uppercase">Proses Render Gagal</p>
                        <p className="text-xs sm:text-sm mt-0.5">{renderError}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        updateCurrentProject({ resolution: '720p' });
                        showToast('Resolusi diubah ke 720p HD. Silakan klik Render Video MP4 lagi.', 'info');
                      }}
                      className="px-3.5 py-2 rounded-lg bg-rose-800 hover:bg-rose-700 text-white text-xs font-bold shrink-0"
                    >
                      Gunakan 720p HD
                    </button>
                  </div>
                )}

                {isRenderingVideo && (
                  <div className="p-4 rounded-xl bg-[#131b38] border border-purple-700/60 space-y-2.5">
                    <div className="flex items-center justify-between text-xs sm:text-sm font-semibold">
                      <span className="text-purple-300 flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>{renderProgress.step}</span>
                      </span>
                      <span className="text-white font-bold">{renderProgress.percent}%</span>
                    </div>
                    <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-purple-600 to-emerald-500 transition-all duration-200"
                        style={{ width: `${renderProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                  <p className="text-xs text-slate-400">
                    {isAudioUpToDate
                      ? 'Audio narasi sudah siap — proses render akan langsung menggabungkan visual, subtitle, narasi, dan musik latar.'
                      : 'Jika audio narasi belum dibuat, tombol ini otomatis membuat audio narasi terlebih dahulu lalu merender MP4.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleRenderMp4Video}
                    disabled={isRenderingVideo || !fullScriptText}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-40 text-white font-bold text-sm shadow-lg shadow-purple-900/50 transition shrink-0"
                  >
                    <Video className="w-5 h-5" />
                    {isRenderingVideo
                      ? 'Sedang Merender MP4...'
                      : currentProject.videoUrl
                      ? 'Render Ulang Video MP4'
                      : 'Render Video MP4 Sekarang'}
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* ==================================================================
              PAGE 3: PREVIEW & DOWNLOAD MP4 (+ SEPARATE AUDIO & COPY METADATA)
             ================================================================== */}
          {activeTab === 'preview' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold text-white">Pratinjau & Download MP4</h2>
                  <p className="text-sm text-slate-400">
                    Putar pratinjau untuk memastikan suara narator, musik latar lembut, dan subtitle sudah sesuai, lalu unduh MP4 untuk Anda unggah ke YouTube.
                  </p>
                </div>
                {getStatusBadge(currentProject.status)}
              </div>

              {!currentProject.videoUrl ? (
                <div className="bg-[#0e142b] rounded-2xl border border-slate-800 p-10 text-center space-y-4">
                  <Film className="w-12 h-12 text-slate-500 mx-auto" />
                  <h3 className="text-lg font-bold text-white">Belum Ada Video MP4 yang Dirender</h3>
                  <p className="text-sm text-slate-400 max-w-md mx-auto">
                    Buka halaman Buat Video MP4 untuk menyiapkan naskah, suara narasi AI perempuan, dan merender video.
                  </p>
                  <button
                    onClick={() => setActiveTab('create')}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-sm"
                  >
                    Ke Halaman Buat Video MP4
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Video Player & Primary Download Actions */}
                  <div className="lg:col-span-7 bg-[#0e142b] rounded-2xl border border-slate-800 p-5 space-y-5">
                    <div
                      className={`w-full mx-auto ${
                        currentProject.aspectRatio === '9:16' ? 'max-w-[340px]' : 'max-w-full'
                      } rounded-xl overflow-hidden bg-black border border-slate-700 shadow-2xl`}
                    >
                      <video
                        key={currentProject.videoUrl}
                        src={currentProject.videoUrl}
                        controls
                        playsInline
                        className="w-full h-auto block"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          triggerFileDownload(
                            currentProject.videoBlob || currentProject.videoUrl,
                            `${slugName}.${currentProject.videoExtension || 'mp4'}`
                          )
                        }
                        className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg shadow-emerald-900/40 transition"
                      >
                        <Download className="w-5 h-5" />
                        Download MP4
                      </button>

                      {currentProject.audioUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            triggerFileDownload(
                              currentProject.audioBlob || currentProject.audioUrl,
                              `${slugName}_narration.${currentProject.audioExtension || 'mp3'}`
                            )
                          }
                          className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold border border-slate-700 transition"
                        >
                          <Volume2 className="w-4 h-4 text-purple-400" />
                          Download Audio Narasi (.{(currentProject.audioExtension || 'mp3').toUpperCase()})
                        </button>
                      )}

                      {currentProject.subtitleCues?.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const srt = buildSrtContent(currentProject.subtitleCues);
                            const srtBlob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
                            triggerFileDownload(srtBlob, `${slugName}_subtitles_en.srt`);
                          }}
                          className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold border border-slate-700 transition"
                        >
                          <Subtitles className="w-4 h-4 text-purple-400" />
                          Download Subtitle (.SRT)
                        </button>
                      )}
                    </div>

                    <div className="bg-[#131b38] rounded-xl p-3.5 border border-slate-800 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Resolusi: <strong>{currentProject.videoResolutionLabel || currentProject.resolution}</strong> • Rasio:{' '}
                        <strong>{currentProject.aspectRatio}</strong>
                      </span>
                      <span>
                        Ukuran File:{' '}
                        <strong>
                          {currentProject.videoBlob
                            ? `${(currentProject.videoBlob.size / (1024 * 1024)).toFixed(2)} MB`
                            : '-'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Separate Audio Player & Ready-to-Paste YouTube Metadata */}
                  <div className="lg:col-span-5 bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-4">
                    <h3 className="text-lg font-bold text-white border-b border-slate-800 pb-3">
                      Audio Terpisah & Teks Siap Unggah Manual ke YouTube
                    </h3>

                    {currentProject.audioUrl && (
                      <div className="bg-[#131b38] p-3.5 rounded-xl border border-slate-700 space-y-2">
                        <span className="text-xs font-semibold text-purple-300 block">
                          File Audio Narasi ({formatDurationClock(currentProject.audioDuration)})
                        </span>
                        <audio src={currentProject.audioUrl} controls className="w-full h-9" />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-400">Judul Video (Inggris)</label>
                        <button
                          type="button"
                          onClick={() => handleCopyText('Judul YouTube', currentProject.metadata.title)}
                          className="inline-flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300 font-semibold"
                        >
                          {copiedField === 'Judul YouTube' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          Salin
                        </button>
                      </div>
                      <input
                        type="text"
                        value={currentProject.metadata.title}
                        onChange={(e) =>
                          updateCurrentProject((p) => ({
                            ...p,
                            metadata: { ...p.metadata, title: e.target.value }
                          }))
                        }
                        className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-400">
                          Deskripsi YouTube (Termasuk Link & Pemberitahuan Affiliate)
                        </label>
                        <button
                          type="button"
                          onClick={() => handleCopyText('Deskripsi YouTube', currentProject.metadata.description)}
                          className="inline-flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300 font-semibold"
                        >
                          {copiedField === 'Deskripsi YouTube' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          Salin
                        </button>
                      </div>
                      <textarea
                        rows={6}
                        value={currentProject.metadata.description}
                        onChange={(e) =>
                          updateCurrentProject((p) => ({
                            ...p,
                            metadata: { ...p.metadata, description: e.target.value }
                          }))
                        }
                        className="w-full bg-[#131b38] border border-slate-700 rounded-xl p-3 text-xs text-slate-200"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-400">Tags YouTube</label>
                        <button
                          type="button"
                          onClick={() => handleCopyText('Tags YouTube', currentProject.metadata.tags)}
                          className="inline-flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300 font-semibold"
                        >
                          {copiedField === 'Tags YouTube' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          Salin
                        </button>
                      </div>
                      <input
                        type="text"
                        value={currentProject.metadata.tags}
                        onChange={(e) =>
                          updateCurrentProject((p) => ({
                            ...p,
                            metadata: { ...p.metadata, tags: e.target.value }
                          }))
                        }
                        className="w-full bg-[#131b38] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================================================================
              PAGE 4: SAVED PROJECTS / HISTORY
             ================================================================== */}
          {activeTab === 'history' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold text-white">Proyek Tersimpan</h2>
                  <p className="text-sm text-slate-400">
                    Naskah, audio narasi, subtitle, dan video MP4 disimpan secara lokal di browser Anda tanpa memerlukan akun Google.
                  </p>
                </div>
                <button
                  onClick={handleCreateNewProject}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-bold"
                >
                  <PlusCircle className="w-4 h-4" /> Proyek Baru
                </button>
              </div>

              <div className="space-y-3">
                {projects.map((proj) => (
                  <div
                    key={proj.id}
                    className={`bg-[#0e142b] rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                      proj.id === currentProject.id ? 'border-purple-600' : 'border-slate-800'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-base font-bold text-white">
                          {proj.productName || 'Proyek Tanpa Nama'}
                        </h3>
                        {getStatusBadge(proj.status)}
                        {proj.id === currentProject.id && (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800">
                            Aktif
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        Detail: {proj.specifications || '-'} • Harga: {proj.currency} {proj.price || '-'} • Format:{' '}
                        {proj.aspectRatio} ({proj.resolution || '1080p'})
                      </p>
                      {proj.errorLog && (
                        <p className="text-xs text-rose-400 font-medium">Catatan error terakhir: {proj.errorLog}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          setCurrentProjectId(proj.id);
                          setActiveTab('create');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold border border-slate-700"
                      >
                        Edit Proyek
                      </button>

                      {proj.videoUrl && (
                        <button
                          onClick={() => {
                            setCurrentProjectId(proj.id);
                            setActiveTab('preview');
                          }}
                          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold"
                        >
                          <Download className="w-3.5 h-3.5" /> Unduh MP4
                        </button>
                      )}

                      <button
                        onClick={() => handleDuplicateProject(proj)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                      >
                        <Copy className="w-3.5 h-3.5" /> Duplikat
                      </button>

                      <button
                        onClick={() => handleDeleteProject(proj.id)}
                        className="p-2 rounded-xl bg-rose-950/80 hover:bg-rose-800 text-rose-300"
                        title="Hapus Proyek"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================================================================
              PAGE 5: SERVER SERVICE STATUS & VERCEL ENVIRONMENT SETUP
             ================================================================== */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold text-white">Status Layanan & Konfigurasi Server Vercel</h2>
                <p className="text-sm text-slate-400">
                  Seluruh secret/API key dikelola secara aman di sisi server Vercel dan tidak pernah diminta atau disimpan di browser.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-white">Layanan TTS Suara AI Inggris</h3>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-950 text-emerald-300 border border-emerald-700">
                      Terhubung
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Endpoint server <code>/api/tts</code> aktif dan menyediakan suara narator perempuan bahasa Inggris (Aria, Jenny, Michelle, Sonia, Natasha) beserta sinkronisasi kalimat untuk subtitle. Jika <code>GEMINI_API_KEY</code> aktif, suara Gemini Native Audio TTS juga otomatis tersedia.
                  </p>
                </div>

                <div className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-white">Layanan Naskah Gemini AI</h3>
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                        serviceStatus.geminiConfigured
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                          : 'bg-amber-950 text-amber-300 border-amber-700'
                      }`}
                    >
                      {serviceStatus.geminiConfigured ? 'GEMINI_API_KEY Terdeteksi' : 'Belum Dikonfigurasi'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Endpoint server <code>/api/script</code> menggunakan header <code>x-goog-api-key</code> di sisi server Vercel. Jika Gemini belum dikonfigurasi atau mengalami kendala izin/kuota, aplikasi tetap mengizinkan penulisan naskah manual, pembuatan audio TTS, dan render MP4 tanpa hambatan.
                  </p>
                </div>
              </div>

              <div className="bg-[#0e142b] rounded-2xl border border-slate-800 p-6 space-y-4">
                <h3 className="text-base font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
                  <Server className="w-5 h-5 text-purple-400" />
                  Panduan Environment Variable di Vercel (Server-Side)
                </h3>

                <div className="space-y-3 text-xs sm:text-sm text-slate-300">
                  <p>
                    Untuk mengaktifkan fitur <strong>Generate Naskah AI (Gemini)</strong> di produksi, tambahkan variabel berikut pada proyek Vercel Anda (<strong>Settings → Environment Variables</strong>):
                  </p>
                  <div className="bg-[#131b38] border border-slate-700 rounded-xl p-4 font-mono text-xs text-purple-200">
                    Nama Variabel: <strong>GEMINI_API_KEY</strong>
                    <br />
                    Tipe: <strong>Secret / Sensitive</strong> (Server-only — jangan gunakan awalan VITE_)
                    <br />
                    Environment: <strong>Production, Preview, Development</strong>
                  </div>
                  <ul className="list-disc list-inside space-y-1.5 text-xs text-slate-400">
                    <li>Pastikan API key berasal dari Google AI Studio / proyek Google Cloud yang mengaktifkan <strong>Generative Language API</strong>.</li>
                    <li>Jangan membatasi API key tersebut dengan HTTP Referrer website karena pemanggilan dilakukan dari fungsi server Vercel, bukan dari browser pengunjung.</li>
                    <li>Setelah menyimpan variabel di Vercel Dashboard, lakukan redeploy agar fungsi server memuat variabel terbaru.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
