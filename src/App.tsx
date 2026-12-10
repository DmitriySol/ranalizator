import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import ImageCanvas from './components/ImageCanvas';
import ControlPanel from './components/ControlPanel';
import type { Point, ImageTransform, HistoryRecord } from './types';
import { ThemeMode, WoundType } from './types';
import { polygonArea, distance } from './utils/geometry';
import { autoDetectWound, DEFAULT_SENSITIVITY, getDetectionPreview } from './utils/imageProcessing';

const HISTORY_KEY = 'woundscan_history';
const SETTINGS_KEY = 'woundscan_settings';

interface SavedSettings {
  theme: ThemeMode;
  units: 'cm' | 'mm';
  precision: number;
}

function loadSettings(): SavedSettings {
  try {
    const s = localStorage.getItem(SETTINGS_KEY);
    if (s) {
      const parsed = JSON.parse(s);
      return {
        theme: (parsed.theme === 'dark' ? 'dark' : 'light') as ThemeMode,
        units: parsed.units === 'mm' ? 'mm' : 'cm',
        precision: parsed.precision ?? 2,
      };
    }
  } catch {}
  return { theme: ThemeMode.LIGHT, units: 'cm', precision: 2 };
}

function loadHistory(): HistoryRecord[] {
  try {
    const s = localStorage.getItem(HISTORY_KEY);
    if (s) return JSON.parse(s);
  } catch {}
  return [];
}

export default function App() {
  // Image state
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageFileName, setImageFileName] = useState<string>('');
  const [transform, setTransform] = useState<ImageTransform>({
    brightness: 1,
    contrast: 1,
    rotation: 0,
    flipH: false,
    flipV: false,
  });
  const [zoom, setZoom] = useState(1);
  const [fitTrigger, setFitTrigger] = useState(0);

  // Measurement state
  const [manualMode, setManualMode] = useState(true);
  const [contourPoints, setContourPoints] = useState<Point[]>([]);
  const [referencePoints, setReferencePoints] = useState<Point[]>([]);
  const [referenceActive, setReferenceActive] = useState(false);
  const [referenceLengthPx, setReferenceLengthPx] = useState(0);
  const [referenceLengthCm, setReferenceLengthCm] = useState(1.0);
  const [depthCm, setDepthCm] = useState(0);
  const [woundType, setWoundType] = useState<string>(WoundType.OTHER);
  const [patient, setPatient] = useState('');
  const [doctor, setDoctor] = useState('');
  const [comment, setComment] = useState('');
  const [measuredArea, setMeasuredArea] = useState<{
    points: Point[]; pixels: number; centimeters: number; value: number;
  } | null>(null);
  const [measuredVolume, setMeasuredVolume] = useState<{
    area: typeof measuredArea; depth: number; value: number;
  } | null>(null);

  // Settings
  const saved = loadSettings();
  const [theme, setTheme] = useState<ThemeMode>(saved.theme);
  const [units, setUnits] = useState<'cm' | 'mm'>(saved.units);
  const [precision, setPrec] = useState(saved.precision);

  const lastAreaCm2 = measuredArea && measuredArea.points === contourPoints &&
    measuredArea.pixels === referenceLengthPx && measuredArea.centimeters === referenceLengthCm
    ? measuredArea.value : null;
  const lastVolumeCm3 = lastAreaCm2 !== null && measuredVolume &&
    measuredVolume.area === measuredArea && measuredVolume.depth === depthCm
    ? measuredVolume.value : null;
  const resultArea = lastAreaCm2 === null ? '' : formatArea(lastAreaCm2);
  const resultVolume = lastVolumeCm3 === null ? '' : formatVolume(lastVolumeCm3);

  // History
  const [history, setHistory] = useState<HistoryRecord[]>(loadHistory);
  const [status, setStatus] = useState('Готов к работе');
  const [autoSensitivity, setAutoSensitivity] = useState(DEFAULT_SENSITIVITY);
  const [isDetecting, setIsDetecting] = useState(false);
  const [debugPreviewUrl, setDebugPreviewUrl] = useState<string | null>(null);

  // Report
  const [reportText, setReportText] = useState('');

  // Image settings dialog
  const [showImageSettings, setShowImageSettings] = useState(false);
  const [tempBrightness, setTempBrightness] = useState(1);
  const [tempContrast, setTempContrast] = useState(1);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  // Global drag-and-drop
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      if ((e as any).clientX === 0 && (e as any).clientY === 0) {
        setDragOver(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('image/')) {
        handleLoadImage(file);
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // Persist settings
  useEffect(() => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ theme, units, precision })
    );
  }, [theme, units, precision]);

  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  }, [history]);

  // Dark theme on html
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        handleSaveImage();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, contourPoints, referencePoints, theme, patient, resultArea, resultVolume, woundType, transform]);

  const knownPatients = useMemo(() => {
    const set = new Set<string>();
    for (const h of history) {
      if (h.patient && h.patient !== 'Не указан') set.add(h.patient);
    }
    if (patient.trim()) set.add(patient.trim());
    return Array.from(set).sort();
  }, [history, patient]);

  const knownDoctors = useMemo(() => {
    const set = new Set<string>();
    for (const h of history) {
      if (h.doctor) set.add(h.doctor);
    }
    if (doctor.trim()) set.add(doctor.trim());
    return Array.from(set).sort();
  }, [history, doctor]);

  function formatArea(areaCm2: number): string {
    const p = Math.max(1, Math.min(6, precision));
    if (units === 'mm') {
      return `${(areaCm2 * 100).toFixed(p)} мм²`;
    }
    return `${areaCm2.toFixed(p)} см²`;
  }

  function formatVolume(volCm3: number): string {
    const p = Math.max(1, Math.min(6, precision));
    if (units === 'mm') {
      return `${(volCm3 * 1000).toFixed(p)} мм³`;
    }
    return `${volCm3.toFixed(p)} см³`;
  }

  // Image loading
  const handleLoadImage = (file: File) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setStatus('Не удалось прочитать изображение');
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      setImage(img);
      setImageFileName(file.name);
      setTransform({ brightness: 1, contrast: 1, rotation: 0, flipH: false, flipV: false });
      setTempBrightness(1);
      setTempContrast(1);
      resetMeasurements(true);
      setFitTrigger((t) => t + 1);
      setStatus(`Загружено: ${file.name}`);
    };
    img.src = url;
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleLoadImage(file);
    e.target.value = '';
  };

  // Rotate/flip
  const rotateImage = (deg: number) => {
    if (!image) return;
    setTransform((t) => ({ ...t, rotation: (t.rotation + deg + 360) % 360 }));
    resetMeasurements(true);
    setFitTrigger((t) => t + 1);
  };

  const flipImage = (mode: 'h' | 'v') => {
    if (!image) return;
    setTransform((t) =>
      mode === 'h' ? { ...t, flipH: !t.flipH } : { ...t, flipV: !t.flipV }
    );
    resetMeasurements(true);
  };

  const zoomBy = (factor: number) => {
    setZoom((z) => Math.max(0.1, Math.min(5, z * factor)));
  };

  const resetZoom = () => {
    setZoom(1);
    setFitTrigger((t) => t + 1);
  };

  // Measurement handlers
  const onContourAdd = (p: Point) => {
    setContourPoints((pts) => [...pts, p]);
  };

  const onContourMove = (index: number, p: Point) => {
    setContourPoints((pts) => {
      const next = [...pts];
      next[index] = p;
      return next;
    });
  };

  const onReferenceAdd = (p: Point) => {
    setReferencePoints((pts) => {
      if (pts.length >= 2) return [p];
      const next = [...pts, p];
      if (next.length === 2) {
        const d = distance(next[0], next[1]);
        setReferenceLengthPx(d);
        setReferenceActive(false);
        setStatus(`Эталон: ${d.toFixed(1)} пикселей = ${referenceLengthCm} см`);
      }
      return next;
    });
  };

  const startReference = () => {
    setReferenceActive(true);
    setReferencePoints([]);
    setReferenceLengthPx(0);
    setStatus('Кликните две точки на изображении для установки эталона');
  };

  const handleManualModeChange = (manual: boolean) => {
    setManualMode(manual);
    if (manual) {
      setStatus('Ручной режим: кликайте по изображению, чтобы добавить точки контура. Перетаскивайте точки для коррекции.');
    } else {
      setStatus('Автоматический режим: настройте чувствительность и нажмите "Автоопределение". Затем можно подкорректировать точки вручную.');
    }
  };

  const handleAutoDetect = async () => {
    if (!image) {
      alert('Сначала загрузите изображение');
      return;
    }
    setIsDetecting(true);
    setStatus('Выполняется автоматическое определение...');
    await new Promise((r) => setTimeout(r, 30));
    try {
      const result = autoDetectWound(image, transform, autoSensitivity);
      if (!result) {
        // Show diagnostic preview automatically
        const preview = getDetectionPreview(image, transform, autoSensitivity);
        if (preview) {
          setDebugPreviewUrl(preview.dataUrl);
          setStatus(
            `Рана не выделена как единая область. Алгоритм отметил ${preview.foundPixels.toLocaleString()} пикселей — см. предпросмотр.`
          );
        } else {
          setStatus('Рана не обнаружена.');
        }
      } else {
        setContourPoints(result.points);
        setReferenceActive(false);
        setStatus(
          `Автоопределение выполнено: ${result.points.length} опорных точек, ~${result.pixelCount.toLocaleString()} пикселей. Теперь установите эталон и измерьте площадь.`
        );
      }
    } catch (e) {
      console.error(e);
      alert('Ошибка при автоопределении');
      setStatus('Ошибка автоопределения');
    } finally {
      setIsDetecting(false);
    }
  };

  const handleShowDetectionPreview = () => {
    if (!image) {
      alert('Сначала загрузите изображение');
      return;
    }
    const preview = getDetectionPreview(image, transform, autoSensitivity);
    if (preview) {
      setDebugPreviewUrl(preview.dataUrl);
      setStatus(`Предпросмотр: алгоритм отметил ${preview.foundPixels.toLocaleString()} пикселей.`);
    }
  };

  const resetMeasurements = (silent = false) => {
    setContourPoints([]);
    setReferencePoints([]);
    setReferenceLengthPx(0);
    setReferenceActive(false);
    setMeasuredArea(null);
    setMeasuredVolume(null);
    if (!silent) setStatus('Измерения сброшены');
  };

  const measureArea = () => {
    if (contourPoints.length < 3) {
      alert('Недостаточно точек для измерения площади (нужно минимум 3)');
      return;
    }
    if (!(referenceLengthPx > 0 && referenceLengthCm > 0)) {
      alert('Сначала установите эталон измерения');
      return;
    }
    const pxArea = polygonArea(contourPoints);
    const pxToCm = referenceLengthCm / referenceLengthPx;
    const cm2 = pxArea * pxToCm * pxToCm;
    setMeasuredArea({ points: contourPoints, pixels: referenceLengthPx, centimeters: referenceLengthCm, value: cm2 });
    setStatus(`Площадь измерена: ${formatArea(cm2)}`);
  };

  const measureVolume = () => {
    if (lastAreaCm2 === null) {
      alert('Сначала измерьте площадь');
      return;
    }
    if (depthCm <= 0) {
      alert('Укажите глубину раны (в см)');
      return;
    }
    const vol = lastAreaCm2 * depthCm * 0.7;
    setMeasuredVolume({ area: measuredArea, depth: depthCm, value: vol });
    setStatus(`Расчётный объём: ${formatVolume(vol)}`);
  };

  // Apply temp image settings
  const applyTempSettings = () => {
    setTransform((t) => ({ ...t, brightness: tempBrightness, contrast: tempContrast }));
  };
  const resetImageSettings = () => {
    setTempBrightness(1);
    setTempContrast(1);
    setTransform((t) => ({ ...t, brightness: 1, contrast: 1 }));
  };

  // Save result to history
  const saveResult = () => {
    if (lastAreaCm2 === null) {
      alert('Нет результатов для сохранения');
      return;
    }
    let pt = patient.trim();
    if (!pt) {
      if (!confirm('Пациент не указан. Сохранить как "Не указан"?')) return;
      pt = 'Не указан';
    }
    const rec: HistoryRecord = {
      date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      wound_type: woundType,
      area: lastAreaCm2,
      volume: lastVolumeCm3,
      depth: depthCm,
      reference_length: referenceLengthCm,
      patient: pt,
      doctor: doctor.trim() || undefined,
      comment: comment.trim() || undefined,
    };
    setHistory((h) => [...h, rec]);
    setStatus('Результат сохранен в историю');
  };

  // Export CSV
  const exportCsv = () => {
    if (history.length === 0) {
      alert('Нет данных для экспорта');
      return;
    }
    const rows = [
      ['Пациент', 'Врач', 'Дата', 'Тип раны', 'Площадь (см²)', 'Объем (см³)', 'Глубина (см)', 'Комментарий'],
      ...history.map((h) => [
        h.patient || 'Не указан',
        h.doctor || '',
        h.date,
        h.wound_type,
        h.area.toFixed(2),
        h.volume?.toFixed(2) ?? '',
        h.depth.toFixed(2),
        h.comment || '',
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadBlob(csv, 'ranalizator_report.csv', 'text/csv;charset=utf-8');
    setStatus('CSV экспортирован');
  };

  // Save annotated image
  const handleSaveImage = () => {
    if (!image) {
      alert('Нет изображения для сохранения');
      return;
    }
    // Render image at original resolution with overlays
    const canvas = document.createElement('canvas');
    const rot = ((transform.rotation % 360) + 360) % 360;
    const iw = image.naturalWidth;
    const ih = image.naturalHeight;
    const outW = rot === 90 || rot === 270 ? ih : iw;
    const outH = rot === 90 || rot === 270 ? iw : ih;
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d')!;

    ctx.save();
    ctx.filter = `brightness(${transform.brightness}) contrast(${transform.contrast})`;
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rot * Math.PI) / 180);
    if (transform.flipH) ctx.scale(-1, 1);
    if (transform.flipV) ctx.scale(1, -1);
    const dw = rot === 90 || rot === 270 ? outH : outW;
    const dh = rot === 90 || rot === 270 ? outW : outH;
    ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    const colors = theme === 'dark'
      ? { draw: '#FF5555', ref: '#5555FF' }
      : { draw: '#FF0000', ref: '#0000FF' };

    // Reference line
    if (referencePoints.length === 2) {
      ctx.beginPath();
      ctx.moveTo(referencePoints[0].x, referencePoints[0].y);
      ctx.lineTo(referencePoints[1].x, referencePoints[1].y);
      ctx.strokeStyle = colors.ref;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const p of referencePoints) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = colors.ref;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Contour
    if (contourPoints.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(contourPoints[0].x, contourPoints[0].y);
      for (let i = 1; i < contourPoints.length; i++) {
        ctx.lineTo(contourPoints[i].x, contourPoints[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,0,0,0.25)';
      ctx.fill();
      ctx.strokeStyle = colors.draw;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (contourPoints.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(contourPoints[0].x, contourPoints[0].y);
      for (let i = 1; i < contourPoints.length; i++) {
        ctx.lineTo(contourPoints[i].x, contourPoints[i].y);
      }
      ctx.strokeStyle = colors.draw;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    for (const p of contourPoints) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = colors.draw;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Info text - multi-line
    ctx.font = '20px sans-serif';
    const infoLines: string[] = [
      `Пациент: ${patient || 'Не указан'}${doctor.trim() ? `   |   Врач: ${doctor.trim()}` : ''}`,
      `Площадь: ${resultArea || '—'}   |   Объем: ${resultVolume || '—'}   |   Тип: ${woundType}`,
    ];
    if (comment.trim()) {
      // Wrap long comment text manually
      const maxWidth = canvas.width - 60;
      const words = `Комментарий: ${comment.trim()}`.split(/\s+/);
      let line = '';
      const wrapped: string[] = [];
      for (const w of words) {
        const test = line ? line + ' ' + w : w;
        if (ctx.measureText(test).width > maxWidth && line) {
          wrapped.push(line);
          line = w;
        } else {
          line = test;
        }
      }
      if (line) wrapped.push(line);
      infoLines.push(...wrapped);
    }
    const pad = 10;
    const lineH = 26;
    let maxLineW = 0;
    for (const l of infoLines) {
      const w = ctx.measureText(l).width;
      if (w > maxLineW) maxLineW = w;
    }
    const boxW = maxLineW + pad * 2;
    const boxH = infoLines.length * lineH + pad * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(10, 10, boxW, boxH);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < infoLines.length; i++) {
      ctx.fillText(infoLines[i], 10 + pad, 10 + pad + 20 + i * lineH);
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ranalizator_${Date.now()}.png`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus('Изображение сохранено');
    }, 'image/png');
  };

  const clearHistory = () => {
    if (confirm('Очистить всю историю?')) {
      setHistory([]);
      setStatus('История очищена');
    }
  };

  const generateReport = (): string => {
    if (history.length === 0) return 'Нет данных для отчета';
    const total = history.length;
    const typeStats: Record<string, number> = {};
    for (const h of history) {
      typeStats[h.wound_type] = (typeStats[h.wound_type] || 0) + 1;
    }
    let report = 'ОТЧЕТ ПО ИЗМЕРЕНИЯМ РАН\n';
    report += '='.repeat(50) + '\n\n';
    report += `Всего измерений: ${total}\n\n`;
    report += 'Статистика по типам ран:\n';
    for (const [t, c] of Object.entries(typeStats)) {
      report += `  ${t}: ${c} (${((c / total) * 100).toFixed(1)}%)\n`;
    }
    report += '\nПоследние измерения:\n';
    for (const h of history.slice(-10)) {
      const doc = h.doctor ? ` | Врач: ${h.doctor}` : '';
      report += `${h.date} | ${h.patient}${doc} | ${h.wound_type} | ${h.area.toFixed(2)} см² | ${h.volume == null ? '—' : h.volume.toFixed(2) + ' см³'}\n`;
      if (h.comment) {
        report += `   Комментарий: ${h.comment}\n`;
      }
    }
    return report;
  };

  const saveReport = (text: string) => {
    if (!text.trim()) {
      alert('Нет отчета для сохранения');
      return;
    }
    downloadBlob(text, `ranalizator_report_${Date.now()}.txt`, 'text/plain;charset=utf-8');
    setStatus('Отчет сохранен');
  };

  const resetSettings = () => {
    if (confirm('Сбросить все настройки?')) {
      setUnits('cm');
      setPrec(2);
      setStatus('Настройки сброшены');
    }
  };

  const onFitRequest = useCallback(() => {
    setFitTrigger((t) => t + 1);
  }, []);

  const bgClass = theme === 'dark' ? 'bg-neutral-950 text-neutral-100' : 'bg-neutral-100 text-neutral-900';
  const headerCls = theme === 'dark' ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';

  return (
    <div className={`flex flex-col h-screen ${bgClass} transition-colors`}>
      {/* Top toolbar */}
      <header className={`border-b ${headerCls} px-4 py-2 shadow-sm`}>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 shadow">
              {/* Bandage / plaster icon */}
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-35 12 12)" fill="rgba(255,255,255,0.18)" />
                <rect x="6.5" y="9.5" width="11" height="5" rx="1" transform="rotate(-35 12 12)" fill="rgba(255,255,255,0.35)" />
                <g transform="rotate(-35 12 12)">
                  <circle cx="9" cy="12" r="0.6" fill="white" />
                  <circle cx="11" cy="10.5" r="0.6" fill="white" />
                  <circle cx="11" cy="13.5" r="0.6" fill="white" />
                  <circle cx="13" cy="12" r="0.6" fill="white" />
                  <circle cx="15" cy="10.5" r="0.6" fill="white" />
                  <circle cx="15" cy="13.5" r="0.6" fill="white" />
                </g>
              </svg>
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">Ранализатор</h1>
              <p className="text-xs opacity-60 leading-tight">Анализ ран и динамики заживления</p>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.bmp,.dib,.jpeg,.jpg,.jpe,.jp2,.jfif,.png,.webp,.tiff,.tif,.tga"
              className="hidden"
              onChange={onFileChange}
            />
            <ToolbarButton dark={theme === 'dark'} onClick={() => fileInputRef.current?.click()}>
              📂 Открыть
            </ToolbarButton>
            <ToolbarButton dark={theme === 'dark'} onClick={handleSaveImage} disabled={!image}>
              💾 Сохранить
            </ToolbarButton>
            <div className="w-px h-6 bg-current opacity-20 mx-1" />
            <ToolbarButton dark={theme === 'dark'} onClick={() => zoomBy(1.2)} disabled={!image}>
              🔍+
            </ToolbarButton>
            <ToolbarButton dark={theme === 'dark'} onClick={() => zoomBy(0.8)} disabled={!image}>
              🔍-
            </ToolbarButton>
            <ToolbarButton dark={theme === 'dark'} onClick={resetZoom} disabled={!image}>
              100%
            </ToolbarButton>
            <div className="w-px h-6 bg-current opacity-20 mx-1" />
            <ToolbarButton dark={theme === 'dark'} onClick={() => rotateImage(90)} disabled={!image}>
              ↻ 90°
            </ToolbarButton>
            <ToolbarButton dark={theme === 'dark'} onClick={() => rotateImage(-90)} disabled={!image}>
              ↺ 90°
            </ToolbarButton>
            <ToolbarButton dark={theme === 'dark'} onClick={() => flipImage('h')} disabled={!image}>
              ↔ Отраз.
            </ToolbarButton>
            <ToolbarButton dark={theme === 'dark'} onClick={() => flipImage('v')} disabled={!image}>
              ↕ Отраз.
            </ToolbarButton>
          </div>
        </div>
      </header>

      {/* Drag overlay */}
      {dragOver && (
        <div className="fixed inset-0 bg-green-600/20 border-4 border-dashed border-green-500 z-50 pointer-events-none flex items-center justify-center">
          <div className="bg-green-600 text-white px-8 py-4 rounded-xl text-xl font-bold shadow-2xl">
            📥 Перетащите изображение для загрузки
          </div>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex gap-3 p-3 min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {!image ? (
            <div className={`flex-1 overflow-auto rounded-lg border-2 border-dashed ${
              theme === 'dark' ? 'border-neutral-700 bg-neutral-900' : 'border-neutral-300 bg-white'
            }`}>
              <div className="w-full max-w-5xl mx-auto p-6 md:p-8">
                <div className="text-center mb-8">
                  <div className="text-7xl mb-4">🩹</div>
                  <h2 className="text-3xl font-bold mb-3">Загрузите изображение раны</h2>
                  <p className="text-base opacity-80 mb-5 max-w-2xl mx-auto px-4 break-words">
                    Поддерживаются форматы: BMP, JPEG (включая JFIF), PNG, WebP, TIFF, TGA и&nbsp;другие.
                    Нажмите кнопку, перетащите файл в окно или используйте Ctrl+O.
                  </p>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="px-8 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold text-base transition-colors shadow-md"
                  >
                    📂 Выбрать изображение
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mt-4">
                  <TipCard
                    theme={theme}
                    accent="blue"
                    step={1}
                    icon="📏"
                    title="Эталон измерения"
                    text="Введите длину эталона в сантиметрах (например, длину линейки на снимке), нажмите «Установить эталон» и отметьте две точки этой длины прямо на фото."
                  />
                  <TipCard
                    theme={theme}
                    accent="green"
                    step={2}
                    icon="✏️"
                    title="Контур раны"
                    text="Кликайте по краю раны на изображении, обходя её по периметру. Точки можно перетаскивать для коррекции, а лишние — удалять правой кнопкой мыши."
                  />
                  <TipCard
                    theme={theme}
                    accent="amber"
                    step={3}
                    icon="📐"
                    title="Измерение"
                    text="Выберите тип раны, при необходимости укажите глубину и нажмите «Измерить площадь». Затем «Измерить объём» — если задана глубина."
                  />
                  <TipCard
                    theme={theme}
                    accent="violet"
                    step={4}
                    icon="👨‍⚕️"
                    title="Пациент и врач"
                    text="Укажите ФИО пациента, лечащего врача и комментарий. Все поля сохраняются вместе с измерением и попадают в историю и отчёты."
                  />
                  <TipCard
                    theme={theme}
                    accent="rose"
                    step={5}
                    icon="📊"
                    title="История и отчёты"
                    text="Сохраните результат кнопкой «Сохранить результат». На вкладке «История» данные группируются по пациентам, на вкладке «Отчёт» формируется текстовая сводка."
                  />
                  <TipCard
                    theme={theme}
                    accent="cyan"
                    step={6}
                    icon="⌨️"
                    title="Горячие клавиши"
                    text="Ctrl+O — открыть, Ctrl+S — сохранить аннотированное изображение, колесо мыши — масштаб, Shift+перетаскивание — панорамирование, ПКМ по точке — удалить точку."
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              <ImageCanvas
                image={image}
                transform={transform}
                zoom={zoom}
                onZoomChange={setZoom}
                contourPoints={contourPoints}
                referencePoints={referencePoints}
                referenceActive={referenceActive}
                manualMode={manualMode}
              onContourAdd={onContourAdd}
              onContourMove={onContourMove}
              onContourRemove={(idx) => setContourPoints((pts) => pts.filter((_, i) => i !== idx))}
              onReferenceAdd={onReferenceAdd}
                theme={theme}
                fitTrigger={fitTrigger}
                onFitRequest={onFitRequest}
              />
            </div>
          )}
          {image && (
            <div
              className={`mt-3 px-4 py-3 rounded-lg border-2 shadow-sm ${
                theme === ThemeMode.DARK
                  ? 'border-amber-500/40 bg-gradient-to-r from-amber-950/40 to-neutral-900/60 text-neutral-200'
                  : 'border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 text-neutral-800'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-white text-sm ${
                    theme === ThemeMode.DARK ? 'bg-amber-500' : 'bg-amber-500'
                  }`}
                >
                  💡
                </span>
                <span className="text-sm font-semibold">Подсказки по управлению</span>
                {contourPoints.length > 0 && (
                  <span
                    className={`ml-auto px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      theme === ThemeMode.DARK
                        ? 'bg-green-500/20 text-green-300 border border-green-500/40'
                        : 'bg-green-100 text-green-800 border border-green-300'
                    }`}
                  >
                    Точек контура: {contourPoints.length}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  { icon: '🖱️', text: 'ЛКМ — добавить точку' },
                  { icon: '✋', text: 'Перетаскивайте точки для коррекции' },
                  { icon: '🗑️', text: 'ПКМ по точке — удалить' },
                  { icon: '🔍', text: 'Колесо мыши — масштаб' },
                  { icon: '⇧', text: 'Shift+перетаскивание — панорамирование' },
                ].map((hint, i) => (
                  <span
                    key={i}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs ${
                      theme === ThemeMode.DARK
                        ? 'border-neutral-700 bg-neutral-800/70'
                        : 'border-neutral-300 bg-white/80'
                    }`}
                  >
                    <span>{hint.icon}</span>
                    <span>{hint.text}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="w-80 flex-shrink-0 min-h-0">
          <ControlPanel
            theme={theme}
            onThemeChange={setTheme}
            units={units}
            onUnitsChange={setUnits}
            precision={precision}
            onPrecisionChange={setPrec}
            manualMode={manualMode}
            onManualModeChange={handleManualModeChange}
            autoSensitivity={autoSensitivity}
            onAutoSensitivityChange={setAutoSensitivity}
            onAutoDetect={handleAutoDetect}
            autoDetecting={isDetecting}
            onShowDetectionPreview={handleShowDetectionPreview}
            referenceLengthCm={referenceLengthCm}
            onReferenceLengthCmChange={setReferenceLengthCm}
            referenceActive={referenceActive}
            onStartReference={startReference}
            referenceLengthPx={referenceLengthPx}
            patient={patient}
            onPatientChange={setPatient}
            knownPatients={knownPatients}
            doctor={doctor}
            onDoctorChange={setDoctor}
            knownDoctors={knownDoctors}
            comment={comment}
            onCommentChange={setComment}
            woundType={woundType}
            onWoundTypeChange={setWoundType}
            depthCm={depthCm}
            onDepthCmChange={setDepthCm}
            resultArea={resultArea}
            resultVolume={resultVolume}
            onMeasureArea={measureArea}
            onMeasureVolume={measureVolume}
            onResetMeasurements={() => resetMeasurements(false)}
            onSaveResult={saveResult}
            onExportCsv={exportCsv}
            history={history}
            onClearHistory={clearHistory}
            onGenerateReport={generateReport}
            reportText={reportText}
            setReportText={setReportText}
            onSaveReport={saveReport}
            onResetSettings={resetSettings}
          />
        </aside>
      </div>

      {/* Status bar */}
      <footer className={`border-t px-4 py-1.5 text-xs flex justify-between items-center ${headerCls}`}>
        <span className="truncate">{status}</span>
        <div className="flex gap-4">
          {image && <span className="opacity-70">📄 {imageFileName}</span>}
          <span className="opacity-70">Масштаб: {Math.round(zoom * 100)}%</span>
        </div>
      </footer>

      {/* Detection debug preview modal */}
      {debugPreviewUrl && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setDebugPreviewUrl(null)}
        >
          <div
            className={`rounded-lg shadow-xl max-w-5xl w-full max-h-[90vh] flex flex-col ${
              theme === ThemeMode.DARK ? 'bg-neutral-900 text-neutral-100' : 'bg-white text-neutral-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-current border-opacity-10">
              <h3 className="text-lg font-bold">Что видит алгоритм</h3>
              <p className="text-xs opacity-70 mt-1">
                Красным подсвечены пиксели, которые алгоритм отнёс к ране.
                Если подсветка не совпадает с реальной раной, отрегулируйте чувствительность и/или яркость и контраст.
                Затем закройте окно и снова нажмите «Автоопределение».
              </p>
            </div>
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-black/30">
              <img src={debugPreviewUrl} alt="detection preview" className="max-w-full max-h-full" />
            </div>
            <div className="p-3 border-t border-current border-opacity-10 flex flex-wrap gap-2 items-center justify-between">
              <div className="flex items-center gap-3 text-sm">
                <label>Чувствительность:</label>
                <input
                  type="range"
                  min="0.15"
                  max="1"
                  step="0.05"
                  value={autoSensitivity}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setAutoSensitivity(v);
                    const preview = getDetectionPreview(image!, transform, v);
                    if (preview) setDebugPreviewUrl(preview.dataUrl);
                  }}
                  className="accent-green-600 w-48"
                />
                <span className="font-bold">{Math.round(autoSensitivity * 100)}%</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setDebugPreviewUrl(null);
                    handleAutoDetect();
                  }}
                  className="px-4 py-2 rounded text-sm bg-green-600 hover:bg-green-700 text-white"
                >
                  🔍 Определить контур
                </button>
                <button
                  onClick={() => setDebugPreviewUrl(null)}
                  className={`px-4 py-2 rounded text-sm ${
                    theme === ThemeMode.DARK
                      ? 'bg-neutral-800 hover:bg-neutral-700'
                      : 'bg-neutral-200 hover:bg-neutral-300'
                  }`}
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Image settings modal */}
      {showImageSettings && image && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
          onClick={() => setShowImageSettings(false)}
        >
          <div
            className={`rounded-lg shadow-xl w-full max-w-md p-5 ${
              theme === 'dark' ? 'bg-neutral-900 text-neutral-100' : 'bg-white text-neutral-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-4">Настройки изображения</h3>

            <div className="mb-4">
              <label className="block text-sm mb-1">
                Яркость: <b>{tempBrightness.toFixed(2)}</b>
              </label>
              <input
                type="range"
                min="0.1"
                max="2"
                step="0.05"
                value={tempBrightness}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setTempBrightness(v);
                  setTransform((t) => ({ ...t, brightness: v }));
                }}
                className="w-full accent-green-600"
              />
            </div>
            <div className="mb-4">
              <label className="block text-sm mb-1">
                Контраст: <b>{tempContrast.toFixed(2)}</b>
              </label>
              <input
                type="range"
                min="0.1"
                max="2"
                step="0.05"
                value={tempContrast}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setTempContrast(v);
                  setTransform((t) => ({ ...t, contrast: v }));
                }}
                className="w-full accent-green-600"
              />
            </div>

            <div className="flex gap-2 justify-end">
              <button
                onClick={() => {
                  resetImageSettings();
                  setShowImageSettings(false);
                }}
                className={`px-4 py-2 rounded text-sm ${
                  theme === 'dark'
                    ? 'bg-neutral-800 hover:bg-neutral-700'
                    : 'bg-neutral-200 hover:bg-neutral-300'
                }`}
              >
                Сбросить
              </button>
              <button
                onClick={() => {
                  applyTempSettings();
                  setShowImageSettings(false);
                }}
                className="px-4 py-2 rounded text-sm bg-green-600 hover:bg-green-700 text-white"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type TipAccent = 'blue' | 'green' | 'amber' | 'violet' | 'rose' | 'cyan';

const TIP_ACCENTS: Record<
  TipAccent,
  {
    light: { border: string; ring: string; iconBg: string; iconText: string; titleText: string; badgeBg: string };
    dark: { border: string; ring: string; iconBg: string; iconText: string; titleText: string; badgeBg: string };
  }
> = {
  blue: {
    light: { border: 'border-blue-300', ring: 'shadow-blue-100', iconBg: 'bg-blue-100', iconText: 'text-blue-700', titleText: 'text-blue-800', badgeBg: 'bg-blue-500' },
    dark: { border: 'border-blue-500/50', ring: 'shadow-blue-900/40', iconBg: 'bg-blue-500/20', iconText: 'text-blue-300', titleText: 'text-blue-200', badgeBg: 'bg-blue-500' },
  },
  green: {
    light: { border: 'border-green-300', ring: 'shadow-green-100', iconBg: 'bg-green-100', iconText: 'text-green-700', titleText: 'text-green-800', badgeBg: 'bg-green-500' },
    dark: { border: 'border-green-500/50', ring: 'shadow-green-900/40', iconBg: 'bg-green-500/20', iconText: 'text-green-300', titleText: 'text-green-200', badgeBg: 'bg-green-500' },
  },
  amber: {
    light: { border: 'border-amber-300', ring: 'shadow-amber-100', iconBg: 'bg-amber-100', iconText: 'text-amber-700', titleText: 'text-amber-800', badgeBg: 'bg-amber-500' },
    dark: { border: 'border-amber-500/50', ring: 'shadow-amber-900/40', iconBg: 'bg-amber-500/20', iconText: 'text-amber-300', titleText: 'text-amber-200', badgeBg: 'bg-amber-500' },
  },
  violet: {
    light: { border: 'border-violet-300', ring: 'shadow-violet-100', iconBg: 'bg-violet-100', iconText: 'text-violet-700', titleText: 'text-violet-800', badgeBg: 'bg-violet-500' },
    dark: { border: 'border-violet-500/50', ring: 'shadow-violet-900/40', iconBg: 'bg-violet-500/20', iconText: 'text-violet-300', titleText: 'text-violet-200', badgeBg: 'bg-violet-500' },
  },
  rose: {
    light: { border: 'border-rose-300', ring: 'shadow-rose-100', iconBg: 'bg-rose-100', iconText: 'text-rose-700', titleText: 'text-rose-800', badgeBg: 'bg-rose-500' },
    dark: { border: 'border-rose-500/50', ring: 'shadow-rose-900/40', iconBg: 'bg-rose-500/20', iconText: 'text-rose-300', titleText: 'text-rose-200', badgeBg: 'bg-rose-500' },
  },
  cyan: {
    light: { border: 'border-cyan-300', ring: 'shadow-cyan-100', iconBg: 'bg-cyan-100', iconText: 'text-cyan-700', titleText: 'text-cyan-800', badgeBg: 'bg-cyan-500' },
    dark: { border: 'border-cyan-500/50', ring: 'shadow-cyan-900/40', iconBg: 'bg-cyan-500/20', iconText: 'text-cyan-300', titleText: 'text-cyan-200', badgeBg: 'bg-cyan-500' },
  },
};

function TipCard({
  theme,
  icon,
  title,
  text,
  accent = 'blue',
  step,
}: {
  theme: ThemeMode;
  icon: string;
  title: string;
  text: string;
  accent?: TipAccent;
  step?: number;
}) {
  const isDark = theme === ThemeMode.DARK;
  const a = isDark ? TIP_ACCENTS[accent].dark : TIP_ACCENTS[accent].light;
  return (
    <div
      className={`relative p-5 rounded-xl border-2 text-left transition-all duration-200 shadow-md hover:shadow-lg hover:-translate-y-0.5 ${
        a.border
      } ${a.ring} ${
        isDark ? 'bg-neutral-800/80 hover:bg-neutral-800' : 'bg-white hover:bg-neutral-50'
      }`}
    >
      {typeof step === 'number' && (
        <div
          className={`absolute -top-3 -left-3 w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-lg ring-2 ${
            a.badgeBg
          } ${isDark ? 'ring-neutral-900' : 'ring-white'}`}
        >
          {step}
        </div>
      )}
      <div className="flex items-start gap-3">
        <div
          className={`w-12 h-12 rounded-lg flex items-center justify-center text-2xl flex-shrink-0 ${a.iconBg} ${a.iconText}`}
        >
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className={`font-bold text-base mb-2 ${a.titleText}`}>{title}</div>
          <p className={`text-sm leading-relaxed ${isDark ? 'text-neutral-300' : 'text-neutral-700'}`}>
            {text}
          </p>
        </div>
      </div>
    </div>
  );
}

function ToolbarButton({
  children,
  onClick,
  disabled,
  dark,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  dark?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`px-3 py-1.5 text-sm rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
        dark
          ? 'hover:bg-neutral-800 text-neutral-200'
          : 'hover:bg-neutral-200 text-neutral-700'
      }`}
    >
      {children}
    </button>
  );
}

function downloadBlob(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
