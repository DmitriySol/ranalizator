import { useState, useMemo, useEffect } from 'react';
import type { HistoryRecord } from '../types';
import { ThemeMode, WoundType as WoundTypeEnum } from '../types';

interface ControlPanelProps {
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  units: 'cm' | 'mm';
  onUnitsChange: (u: 'cm' | 'mm') => void;
  precision: number;
  onPrecisionChange: (p: number) => void;
  manualMode: boolean;
  onManualModeChange: (m: boolean) => void;
  autoSensitivity: number;
  onAutoSensitivityChange: (v: number) => void;
  onAutoDetect: () => void;
  autoDetecting: boolean;
  onShowDetectionPreview: () => void;
  referenceLengthCm: number;
  onReferenceLengthCmChange: (v: number) => void;
  referenceActive: boolean;
  onStartReference: () => void;
  referenceLengthPx: number;
  patient: string;
  onPatientChange: (p: string) => void;
  knownPatients: string[];
  doctor: string;
  onDoctorChange: (d: string) => void;
  knownDoctors: string[];
  comment: string;
  onCommentChange: (c: string) => void;
  woundType: string;
  onWoundTypeChange: (w: string) => void;
  depthCm: number;
  onDepthCmChange: (d: number) => void;
  resultArea: string;
  resultVolume: string;
  onMeasureArea: () => void;
  onMeasureVolume: () => void;
  onResetMeasurements: () => void;
  onSaveResult: () => void;
  onExportCsv: () => void;
  history: HistoryRecord[];
  onClearHistory: () => void;
  onGenerateReport: () => string;
  reportText: string;
  setReportText: (s: string) => void;
  onSaveReport: (text: string) => void;
  onResetSettings: () => void;
}

type TabId = 'measurement' | 'history' | 'report' | 'settings';

export default function ControlPanel(props: ControlPanelProps) {
  const [activeTab, setActiveTab] = useState<TabId>('measurement');
  const [historyExpanded, setHistoryExpanded] = useState<Record<string, boolean>>({});

  const groupedHistory = useMemo(() => {
    const groups: Record<string, HistoryRecord[]> = Object.create(null);
    for (const rec of props.history) {
      const patient = rec.patient || 'Не указан';
      if (!groups[patient]) groups[patient] = [];
      groups[patient].push(rec);
    }
    return groups;
  }, [props.history]);

  const isDark = props.theme === 'dark';

  const tabClasses = (id: TabId) => {
    const active = activeTab === id;
    return `flex-1 px-2 py-2 text-xs font-medium transition-colors border-b-2 ${
      active
        ? isDark
          ? 'border-green-500 text-green-400 bg-neutral-800'
          : 'border-green-600 text-green-700 bg-white'
        : isDark
        ? 'border-transparent text-neutral-400 hover:text-neutral-200 bg-neutral-900 hover:bg-neutral-800'
        : 'border-transparent text-neutral-600 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200'
    }`;
  };

  const panelCls = isDark
    ? 'bg-neutral-900 text-neutral-200'
    : 'bg-white text-neutral-900';
  const inputCls = isDark
    ? 'bg-neutral-800 border-neutral-700 text-neutral-100 placeholder-neutral-500 focus:border-green-500'
    : 'bg-white border-neutral-300 text-neutral-900 focus:border-green-500';
  const sectionCls = isDark
    ? 'border-neutral-700 bg-neutral-800/50'
    : 'border-neutral-200 bg-neutral-50';

  return (
    <div
      className={`flex flex-col h-full rounded-lg border ${sectionCls} ${panelCls} overflow-hidden`}
    >
      {/* Tab buttons */}
      <div className={`flex ${isDark ? 'bg-neutral-900' : 'bg-neutral-100'}`}>
        <button className={tabClasses('measurement')} onClick={() => setActiveTab('measurement')}>
          Измерение
        </button>
        <button className={tabClasses('history')} onClick={() => setActiveTab('history')}>
          История
        </button>
        <button className={tabClasses('report')} onClick={() => setActiveTab('report')}>
          Отчет
        </button>
        <button className={tabClasses('settings')} onClick={() => setActiveTab('settings')}>
          Настройки
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {activeTab === 'measurement' && (
          <MeasurementTab
            props={props}
            inputCls={inputCls}
            sectionCls={sectionCls}
            panelCls={panelCls}
          />
        )}
        {activeTab === 'history' && (
          <HistoryTab
            props={props}
            groupedHistory={groupedHistory}
            historyExpanded={historyExpanded}
            setHistoryExpanded={setHistoryExpanded}
            inputCls={inputCls}
            sectionCls={sectionCls}
            panelCls={panelCls}
          />
        )}
        {activeTab === 'report' && (
          <ReportTab
            props={props}
            inputCls={inputCls}
            sectionCls={sectionCls}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsTab
            props={props}
            inputCls={inputCls}
            sectionCls={sectionCls}
          />
        )}
      </div>
    </div>
  );
}

export type SectionAccent = 'blue' | 'green' | 'amber' | 'violet' | 'rose' | 'cyan' | 'neutral';

const SECTION_ACCENTS: Record<
  SectionAccent,
  {
    light: { border: string; leftBar: string; title: string; badge: string };
    dark: { border: string; leftBar: string; title: string; badge: string };
  }
> = {
  blue: {
    light: { border: 'border-blue-300', leftBar: 'bg-blue-500', title: 'text-blue-800', badge: 'bg-blue-500' },
    dark: { border: 'border-blue-500/50', leftBar: 'bg-blue-500', title: 'text-blue-300', badge: 'bg-blue-500' },
  },
  green: {
    light: { border: 'border-green-300', leftBar: 'bg-green-500', title: 'text-green-800', badge: 'bg-green-500' },
    dark: { border: 'border-green-500/50', leftBar: 'bg-green-500', title: 'text-green-300', badge: 'bg-green-500' },
  },
  amber: {
    light: { border: 'border-amber-300', leftBar: 'bg-amber-500', title: 'text-amber-800', badge: 'bg-amber-500' },
    dark: { border: 'border-amber-500/50', leftBar: 'bg-amber-500', title: 'text-amber-300', badge: 'bg-amber-500' },
  },
  violet: {
    light: { border: 'border-violet-300', leftBar: 'bg-violet-500', title: 'text-violet-800', badge: 'bg-violet-500' },
    dark: { border: 'border-violet-500/50', leftBar: 'bg-violet-500', title: 'text-violet-300', badge: 'bg-violet-500' },
  },
  rose: {
    light: { border: 'border-rose-300', leftBar: 'bg-rose-500', title: 'text-rose-800', badge: 'bg-rose-500' },
    dark: { border: 'border-rose-500/50', leftBar: 'bg-rose-500', title: 'text-rose-300', badge: 'bg-rose-500' },
  },
  cyan: {
    light: { border: 'border-cyan-300', leftBar: 'bg-cyan-500', title: 'text-cyan-800', badge: 'bg-cyan-500' },
    dark: { border: 'border-cyan-500/50', leftBar: 'bg-cyan-500', title: 'text-cyan-300', badge: 'bg-cyan-500' },
  },
  neutral: {
    light: { border: 'border-neutral-300', leftBar: 'bg-neutral-400', title: 'text-neutral-700', badge: 'bg-neutral-500' },
    dark: { border: 'border-neutral-600', leftBar: 'bg-neutral-500', title: 'text-neutral-300', badge: 'bg-neutral-600' },
  },
};

function LabeledSection({
  title,
  children,
  sectionCls,
  accent = 'neutral',
  theme,
  defaultOpen = false,
  storageKey,
}: {
  title: string;
  children: React.ReactNode;
  sectionCls: string;
  accent?: SectionAccent;
  theme?: ThemeMode;
  defaultOpen?: boolean;
  storageKey?: string;
}) {
  const isDark = theme === ThemeMode.DARK;
  const a =
    accent && accent !== 'neutral'
      ? isDark
        ? SECTION_ACCENTS[accent].dark
        : SECTION_ACCENTS[accent].light
      : null;

  const persistKey = storageKey ? `ranalizator_section_${storageKey}` : null;
  const [open, setOpen] = useState<boolean>(() => {
    if (persistKey) {
      try {
        const v = localStorage.getItem(persistKey);
        if (v === '1') return true;
        if (v === '0') return false;
      } catch {}
    }
    return defaultOpen;
  });

  useEffect(() => {
    if (persistKey) {
      try {
        localStorage.setItem(persistKey, open ? '1' : '0');
      } catch {}
    }
  }, [open, persistKey]);

  return (
    <div
      className={`relative mb-3 rounded-md border-2 overflow-hidden ${
        a ? a.border : sectionCls
      } ${sectionCls.replace(/border-\S+/g, '')}`}
    >
      {a && <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${a.leftBar}`} />}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 text-left px-3 pl-4 py-2.5 select-none transition-colors ${
          isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'
        }`}
      >
        <span className={`text-sm font-bold flex-1 ${a ? a.title : 'opacity-90'}`}>
          {title}
        </span>
        <span
          className={`inline-flex items-center justify-center w-5 h-5 rounded transition-transform ${
            open ? 'rotate-180' : 'rotate-0'
          } ${a ? a.title : 'opacity-70'}`}
          aria-hidden="true"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M2.5 4.5L6 8l3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {open && (
        <div className="px-3 pl-4 pb-3 pt-1 space-y-2">
          {children}
        </div>
      )}
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  full = true,
  variant = 'primary',
  disabled = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  full?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}) {
  const base =
    'px-3 py-2 text-sm font-medium rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
  const variants: Record<string, string> = {
    primary: 'bg-green-600 hover:bg-green-700 text-white',
    secondary: 'bg-blue-600 hover:bg-blue-700 text-white',
    danger: 'bg-red-600 hover:bg-red-700 text-white',
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${variants[variant]} ${full ? 'w-full' : ''}`}
    >
      {children}
    </button>
  );
}

function GhostButton({
  children,
  onClick,
  full = true,
  dark = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  full?: boolean;
  dark?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 text-sm rounded border transition-colors ${
        full ? 'w-full' : ''
      } ${
        dark
          ? 'border-neutral-700 bg-neutral-800 text-neutral-200 hover:bg-neutral-700'
          : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-100'
      }`}
    >
      {children}
    </button>
  );
}

function MeasurementTab({
  props,
  inputCls,
  sectionCls,
}: {
  props: ControlPanelProps;
  inputCls: string;
  sectionCls: string;
  panelCls: string;
}) {
  const p = props;
  return (
    <div>
      {/* 1. Эталон измерения — blue */}
      <LabeledSection
        title="① Эталон измерения"
        sectionCls={sectionCls}
        accent="blue"
        theme={p.theme}
        storageKey="reference"
        defaultOpen={true}
      >
        <label className="block text-xs opacity-75">Длина эталона (см):</label>
        <input
          type="number"
          step="0.01"
          min="0.01"
          value={p.referenceLengthCm}
          onChange={(e) => p.onReferenceLengthCmChange(parseFloat(e.target.value) || 0)}
          className={`w-full px-2 py-1.5 text-sm rounded border outline-none ${inputCls}`}
        />
        <PrimaryButton variant="secondary" onClick={p.onStartReference}>
          {p.referenceActive ? 'Кликните 2 точки...' : 'Установить эталон'}
        </PrimaryButton>
        {p.referenceLengthPx > 0 && (
          <p className="text-xs opacity-75">
            Эталон: {p.referenceLengthPx.toFixed(1)} px = {p.referenceLengthCm} см
          </p>
        )}
      </LabeledSection>

      {/* 2. Контур раны — green */}
      <LabeledSection
        title="② Контур раны"
        sectionCls={sectionCls}
        accent="green"
        theme={p.theme}
        storageKey="contour"
        defaultOpen={false}
      >
        <p className="text-xs opacity-80">
          Кликайте по краю раны на изображении, чтобы обвести её контур. Точки можно перетаскивать, а лишние — удалять правой кнопкой мыши.
        </p>
        <GhostButton dark={p.theme === ThemeMode.DARK} onClick={p.onResetMeasurements}>
          🗑 Сбросить контур
        </GhostButton>
      </LabeledSection>

      {/* 3. Измерение — amber */}
      <LabeledSection
        title="③ Измерение"
        sectionCls={sectionCls}
        accent="amber"
        theme={p.theme}
        storageKey="measure"
        defaultOpen={false}
      >
        <label className="block text-xs opacity-75">Тип раны:</label>
        <select
          value={p.woundType}
          onChange={(e) => p.onWoundTypeChange(e.target.value)}
          className={`w-full px-2 py-1.5 text-sm rounded border outline-none ${inputCls}`}
        >
          {Object.values(WoundTypeEnum).map((wt) => (
            <option key={wt} value={wt}>
              {wt}
            </option>
          ))}
        </select>
        <label className="block text-xs opacity-75">Глубина (см):</label>
        <input
          type="number"
          step="0.01"
          min="0"
          value={p.depthCm}
          onChange={(e) => p.onDepthCmChange(parseFloat(e.target.value) || 0)}
          className={`w-full px-2 py-1.5 text-sm rounded border outline-none ${inputCls}`}
        />
        <div className="space-y-2 pt-1">
          <PrimaryButton onClick={p.onMeasureArea}>Измерить площадь</PrimaryButton>
          <PrimaryButton variant="secondary" onClick={p.onMeasureVolume}>
            Измерить объём
          </PrimaryButton>
        </div>
        <div
          className={`mt-2 rounded-md p-2 border ${
            p.theme === ThemeMode.DARK
              ? 'border-amber-500/30 bg-amber-500/5'
              : 'border-amber-200 bg-amber-50'
          }`}
        >
          <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-sm">
            <span className="opacity-75">Площадь:</span>
            <span className="font-bold text-green-600 dark:text-green-400">
              {p.resultArea || '—'}
            </span>
            <span className="opacity-75">Объём:</span>
            <span className="font-bold text-blue-600 dark:text-blue-400">
              {p.resultVolume || '—'}
            </span>
          </div>
        </div>
      </LabeledSection>

      {/* 4. Пациент и врач — violet */}
      <LabeledSection
        title="④ Пациент и врач"
        sectionCls={sectionCls}
        accent="violet"
        theme={p.theme}
        storageKey="patient"
        defaultOpen={false}
      >
        <label className="block text-xs opacity-75">Имя или ID пациента:</label>
        <input
          type="text"
          list="patients-list"
          value={p.patient}
          onChange={(e) => p.onPatientChange(e.target.value)}
          placeholder="Например: Иванов И.И."
          className={`w-full px-2 py-1.5 text-sm rounded border outline-none ${inputCls}`}
        />
        <datalist id="patients-list">
          {p.knownPatients.map((pt) => (
            <option key={pt} value={pt} />
          ))}
        </datalist>

        <label className="block text-xs opacity-75 mt-2">Врач:</label>
        <input
          type="text"
          list="doctors-list"
          value={p.doctor}
          onChange={(e) => p.onDoctorChange(e.target.value)}
          placeholder="Например: Петров П.П."
          className={`w-full px-2 py-1.5 text-sm rounded border outline-none ${inputCls}`}
        />
        <datalist id="doctors-list">
          {p.knownDoctors.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>

        <label className="block text-xs opacity-75 mt-2">Комментарий врача:</label>
        <textarea
          value={p.comment}
          onChange={(e) => p.onCommentChange(e.target.value)}
          placeholder="Например: грануляция здоровая, фибрин 10%, признаков инфекции нет..."
          rows={3}
          className={`w-full px-2 py-1.5 text-sm rounded border outline-none resize-y ${inputCls}`}
        />
        <div className="flex items-center justify-between text-[10px] opacity-60">
          <span>{p.comment.length} симв.</span>
          {p.comment && (
            <button
              type="button"
              onClick={() => p.onCommentChange('')}
              className="underline hover:opacity-100"
            >
              очистить
            </button>
          )}
        </div>
      </LabeledSection>

      {/* 5. История и отчёты — rose */}
      <LabeledSection
        title="⑤ История и отчёты"
        sectionCls={sectionCls}
        accent="rose"
        theme={p.theme}
        storageKey="history"
        defaultOpen={false}
      >
        <p className="text-xs opacity-80">
          Сохраните измерение в историю, затем откройте вкладку «История» или «Отчёт», либо выгрузите данные в CSV.
        </p>
        <PrimaryButton onClick={p.onSaveResult}>💾 Сохранить результат</PrimaryButton>
        <GhostButton dark={p.theme === ThemeMode.DARK} onClick={p.onExportCsv}>
          📊 Экспорт в CSV
        </GhostButton>
      </LabeledSection>

      {/* 6. Горячие клавиши — cyan */}
      <LabeledSection
        title="⑥ Горячие клавиши"
        sectionCls={sectionCls}
        accent="cyan"
        theme={p.theme}
        storageKey="hotkeys"
        defaultOpen={false}
      >
        <ul className="text-xs space-y-1 opacity-85">
          <li><b>Ctrl+O</b> — открыть изображение</li>
          <li><b>Ctrl+S</b> — сохранить снимок с разметкой</li>
          <li><b>Колесо мыши</b> — масштаб</li>
          <li><b>Shift+перетаскивание</b> — панорамирование</li>
          <li><b>ЛКМ</b> — добавить точку контура</li>
          <li><b>ПКМ</b> по точке — удалить точку</li>
        </ul>
      </LabeledSection>
    </div>
  );
}

function HistoryTab({
  props,
  groupedHistory,
  historyExpanded,
  setHistoryExpanded,
  sectionCls,
}: {
  props: ControlPanelProps;
  groupedHistory: Record<string, HistoryRecord[]>;
  historyExpanded: Record<string, boolean>;
  setHistoryExpanded: (v: Record<string, boolean>) => void;
  inputCls: string;
  sectionCls: string;
  panelCls: string;
}) {
  const p = props;
  const patientKeys = Object.keys(groupedHistory).sort((a, b) => a.localeCompare(b));
  return (
    <div>
      <div className="flex gap-2 mb-3">
        <GhostButton
          dark={p.theme === 'dark'}
          full={false}
          onClick={() => {
            const allExpanded: Record<string, boolean> = {};
            patientKeys.forEach((k) => (allExpanded[k] = true));
            setHistoryExpanded(allExpanded);
          }}
        >
          Развернуть
        </GhostButton>
        <GhostButton
          dark={p.theme === 'dark'}
          full={false}
          onClick={() => setHistoryExpanded({})}
        >
          Свернуть
        </GhostButton>
      </div>

      <div className={`rounded border ${sectionCls} divide-y divide-neutral-300 dark:divide-neutral-700 max-h-[500px] overflow-y-auto`}>
        {patientKeys.length === 0 && (
          <p className="p-4 text-sm opacity-60 text-center">Нет записей в истории</p>
        )}
        {patientKeys.map((patient) => {
          const isOpen = historyExpanded[patient] ?? true;
          return (
            <div key={patient}>
              <button
                onClick={() =>
                  setHistoryExpanded({ ...historyExpanded, [patient]: !isOpen })
                }
                className={`w-full px-3 py-2 text-left text-sm font-semibold flex justify-between items-center ${
                  p.theme === 'dark' ? 'hover:bg-neutral-700' : 'hover:bg-neutral-100'
                }`}
              >
                <span>{patient}</span>
                <span className="text-xs opacity-60">
                  {groupedHistory[patient].length} записей
                </span>
              </button>
              {isOpen && (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {groupedHistory[patient].map((rec, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-2 text-xs ${
                        p.theme === 'dark' ? 'bg-neutral-900' : 'bg-white'
                      }`}
                    >
                      <div className="flex justify-between items-baseline">
                        <span className="opacity-75">{rec.date}</span>
                        {rec.doctor && (
                          <span className="opacity-60 text-[10px]">врач: {rec.doctor}</span>
                        )}
                      </div>
                      <div className="font-medium">{rec.wound_type}</div>
                      <div className="flex justify-between mt-1">
                        <span>
                          Площ: <b>{rec.area.toFixed(2)} см²</b>
                        </span>
                        <span>
                          Об: <b>{rec.volume == null ? '—' : rec.volume.toFixed(2) + ' см³'}</b>
                        </span>
                      </div>
                      {rec.comment && (
                        <div
                          className={`mt-2 px-2 py-1 rounded text-[11px] italic border-l-2 ${
                            p.theme === 'dark'
                              ? 'bg-neutral-800/60 border-amber-500/70 text-neutral-300'
                              : 'bg-amber-50 border-amber-500 text-neutral-700'
                          }`}
                        >
                          💬 {rec.comment}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3">
        <PrimaryButton variant="danger" onClick={p.onClearHistory}>
          Очистить историю
        </PrimaryButton>
      </div>
    </div>
  );
}

function ReportTab({
  props,
  sectionCls,
}: {
  props: ControlPanelProps;
  inputCls: string;
  sectionCls: string;
}) {
  const p = props;
  return (
    <div>
      <div className="mb-3 flex gap-2">
        <PrimaryButton
          full={false}
          onClick={() => {
            const txt = p.onGenerateReport();
            p.setReportText(txt);
          }}
        >
          Сгенерировать
        </PrimaryButton>
        <GhostButton
          dark={p.theme === 'dark'}
          full={false}
          onClick={() => p.onSaveReport(p.reportText)}
        >
          Сохранить
        </GhostButton>
      </div>
      <textarea
        value={p.reportText}
        onChange={(e) => p.setReportText(e.target.value)}
        className={`w-full h-[400px] p-3 text-sm font-mono rounded border outline-none resize-none ${
          p.theme === 'dark'
            ? 'bg-neutral-800 border-neutral-700 text-neutral-100'
            : 'bg-white border-neutral-300 text-neutral-900'
        }`}
        placeholder="Нажмите 'Сгенерировать' для создания отчета..."
      />
      <div className={`mt-2 text-xs opacity-60 rounded border p-2 ${sectionCls}`}>
        Отчет содержит сводку по всем сохраненным измерениям.
      </div>
    </div>
  );
}

function SettingsTab({
  props,
  inputCls,
  sectionCls,
}: {
  props: ControlPanelProps;
  inputCls: string;
  sectionCls: string;
}) {
  const p = props;
  return (
    <div>
      <LabeledSection title="Внешний вид" sectionCls={sectionCls}>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="radio"
            name="theme"
            checked={p.theme === 'light'}
            onChange={() => p.onThemeChange('light' as ThemeMode)}
            className="accent-green-600"
          />
          Светлая тема
        </label>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="radio"
            name="theme"
            checked={p.theme === 'dark'}
            onChange={() => p.onThemeChange('dark' as ThemeMode)}
            className="accent-green-600"
          />
          Темная тема
        </label>
      </LabeledSection>

      <LabeledSection title="Единицы измерения" sectionCls={sectionCls}>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="radio"
            name="units"
            checked={p.units === 'cm'}
            onChange={() => p.onUnitsChange('cm')}
            className="accent-green-600"
          />
          Сантиметры (см, см², см³)
        </label>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="radio"
            name="units"
            checked={p.units === 'mm'}
            onChange={() => p.onUnitsChange('mm')}
            className="accent-green-600"
          />
          Миллиметры (мм, мм², мм³)
        </label>
      </LabeledSection>

      <LabeledSection title="Точность измерений" sectionCls={sectionCls}>
        <label className="block text-xs opacity-75">Десятичных знаков:</label>
        <input
          type="number"
          min={1}
          max={6}
          value={p.precision}
          onChange={(e) => p.onPrecisionChange(parseInt(e.target.value) || 2)}
          className={`w-20 px-2 py-1.5 text-sm rounded border outline-none ${inputCls}`}
        />
      </LabeledSection>

      <LabeledSection title="Сброс настроек" sectionCls={sectionCls}>
        <PrimaryButton variant="danger" onClick={p.onResetSettings}>
          Сбросить все настройки
        </PrimaryButton>
      </LabeledSection>

      <div className={`rounded-md border p-3 text-xs opacity-75 ${sectionCls}`}>
        <p className="font-semibold mb-1">Горячие клавиши:</p>
        <ul className="space-y-0.5 list-disc list-inside">
          <li>Ctrl+O — открыть изображение</li>
          <li>Ctrl+S — сохранить</li>
          <li>Колесо мыши — масштаб</li>
          <li>Shift+перетаскивание — панорамирование</li>
          <li>ПКМ по точке — удалить</li>
        </ul>
      </div>
    </div>
  );
}
