import React, {useState} from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FolderInput,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILTIN_FIELDBOOK_PATTERNS,
  FieldbookRoundPattern,
  getAllowedSdFace2Options,
  getHorizontalCirclePositionsLabel,
  HorizontalRoundsCount,
  RoundOptionMode,
  SdShotsFace1,
  SdShotsFace2,
  VerticalRoundsCount,
} from '../../utils/fieldbookPatterns';
import {ConfirmDialog} from '../ConfirmDialog';

interface FieldbookPatternScreenProps {
  pattern: FieldbookRoundPattern;
  customPatterns: FieldbookRoundPattern[];
  roundOption: RoundOptionMode;
  onChangePattern: (next: FieldbookRoundPattern) => void;
  onSaveCustomPatterns: (next: FieldbookRoundPattern[]) => void;
  onChangeRoundOption: (mode: RoundOptionMode) => void;
  onBack: () => void;
  onNext: () => void;
  nextLabel?: string;
  headerNextLabel?: string;
}

export const FieldbookPatternScreen: React.FC<FieldbookPatternScreenProps> = ({
  pattern,
  customPatterns,
  roundOption,
  onChangePattern,
  onSaveCustomPatterns,
  onChangeRoundOption,
  onBack,
  onNext,
  nextLabel,
  headerNextLabel,
}) => {
  const [countsOpen, setCountsOpen] = useState(true);
  const [accOpen, setAccOpen] = useState(false);
  const [optOpen, setOptOpen] = useState(true);

  const [showPicker, setShowPicker] = useState(false);
  const [pickerSelectedId, setPickerSelectedId] = useState(pattern.id);
  const [showEditUnlockConfirm, setShowEditUnlockConfirm] = useState(false);
  const [pendingDeletePattern, setPendingDeletePattern] =
    useState<FieldbookRoundPattern | null>(null);
  const [customEditor, setCustomEditor] = useState<{
    mode: 'add' | 'edit';
    draft: FieldbookRoundPattern;
  } | null>(null);

  const allPatterns = [...BUILTIN_FIELDBOOK_PATTERNS, ...customPatterns];
  const isLocked = Boolean(pattern.name);
  const allowedSdF2 = getAllowedSdFace2Options(pattern.sdFace1);

  const applyFieldPatch = (patch: Partial<FieldbookRoundPattern>) => {
    const next: FieldbookRoundPattern = {...pattern, ...patch};
    if (patch.hRounds === 0.5) {
      next.vRounds = 0.5;
    }
    if (patch.sdFace1 !== undefined) {
      const allowed = getAllowedSdFace2Options(patch.sdFace1);
      if (!allowed.includes(next.sdFace2)) {
        next.sdFace2 = allowed[allowed.length - 1];
      }
    }
    onChangePattern(next);
  };

  const handleOpenPicker = () => {
    setPickerSelectedId(pattern.id);
    setShowPicker(true);
  };

  const handleCommitPicker = () => {
    const found = allPatterns.find((p) => p.id === pickerSelectedId);
    if (found) {
      onChangePattern({...found});
    }
    setShowPicker(false);
  };

  const handleUnlockEdit = () => {
    onChangePattern({
      ...pattern,
      id: `custom_unsaved_${Date.now()}`,
      name: '',
      isPreset: false,
    });
    setShowEditUnlockConfirm(false);
  };

  const handleSaveCustomEditor = () => {
    if (!customEditor) return;
    const trimmedName = customEditor.draft.name.trim();
    if (!trimmedName) return;
    const saved: FieldbookRoundPattern = {
      ...customEditor.draft,
      name: trimmedName,
      isPreset: false,
    };
    const nextList =
      customEditor.mode === 'add'
        ? [...customPatterns, saved]
        : customPatterns.map((p) => (p.id === saved.id ? saved : p));
    onSaveCustomPatterns(nextList);
    setPickerSelectedId(saved.id);
    onChangePattern(saved);
    setCustomEditor(null);
  };

  const handleConfirmDeleteCustom = () => {
    if (!pendingDeletePattern) return;
    const nextList = customPatterns.filter((p) => p.id !== pendingDeletePattern.id);
    onSaveCustomPatterns(nextList);
    if (pickerSelectedId === pendingDeletePattern.id) {
      setPickerSelectedId(BUILTIN_FIELDBOOK_PATTERNS[3].id);
    }
    if (pattern.id === pendingDeletePattern.id) {
      onChangePattern({...BUILTIN_FIELDBOOK_PATTERNS[3]});
    }
    setPendingDeletePattern(null);
  };

  const selectedPickerPattern = allPatterns.find((p) => p.id === pickerSelectedId);

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Header */}
      <div className="bg-white border-b border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 min-h-[44px]">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1 shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>戻る</span>
        </button>
        <div className="text-sm font-extrabold text-slate-950 truncate">
          パターン設定
        </div>
        <button
          type="button"
          onClick={onNext}
          className="min-h-[32px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold shrink-0"
        >
          {headerNextLabel ?? '次へ'}
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto scroll-touch p-2 space-y-2">
        {/* Compact Pattern Header + Action Buttons */}
        <div className="rounded-xl bg-[#FEFCE8] border border-[#EAB308] px-2.5 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-950 truncate leading-tight">
              {pattern.name || 'カスタム編集'}
            </div>
            <div className="text-[10.5px] font-mono font-bold text-[#92400E] leading-tight mt-0.5">
              目盛 {getHorizontalCirclePositionsLabel(pattern.hRounds)}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isLocked && (
              <button
                type="button"
                onClick={() => setShowEditUnlockConfirm(true)}
                className="min-h-[32px] px-2.5 rounded-lg bg-white hover:bg-amber-50 border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1"
              >
                <Pencil className="w-3 h-3" />
                <span>編集</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenPicker}
              className="min-h-[32px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>パターン取込</span>
            </button>
          </div>
        </div>

        {/* Section 1: 対回数 (2x2 compact grid) */}
        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => setCountsOpen((v) => !v)}
            className="w-full px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-extrabold text-slate-900"
          >
            <span>対回数</span>
            <div className="flex items-center gap-2">
              {!countsOpen && (
                <span className="font-mono text-[10.5px] font-bold text-slate-500">
                  H{pattern.hRounds} / V{pattern.vRounds} / SD{pattern.sdFace1}-{pattern.sdFace2}
                </span>
              )}
              {countsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          </button>
          {countsOpen && (
            <div className="p-2.5 grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-0.5">
                <span className="block text-[10.5px] font-bold text-slate-600">H対回数</span>
                <select
                  disabled={isLocked}
                  value={pattern.hRounds}
                  onChange={(e) =>
                    applyFieldPatch({
                      hRounds: parseFloat(e.target.value) as HorizontalRoundsCount,
                    })
                  }
                  className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value={0.5}>0.5対回</option>
                  <option value={1}>1対回</option>
                  <option value={2}>2対回</option>
                  <option value={3}>3対回</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="block text-[10.5px] font-bold text-slate-600">V対回数</span>
                <select
                  disabled={isLocked || pattern.hRounds === 0.5}
                  value={pattern.vRounds}
                  onChange={(e) =>
                    applyFieldPatch({
                      vRounds: parseFloat(e.target.value) as VerticalRoundsCount,
                    })
                  }
                  className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value={0.5}>0.5対回</option>
                  <option value={1}>1対回</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="block text-[10.5px] font-bold text-slate-600">SD 1対回 正</span>
                <select
                  disabled={isLocked}
                  value={pattern.sdFace1}
                  onChange={(e) =>
                    applyFieldPatch({
                      sdFace1: parseInt(e.target.value, 10) as SdShotsFace1,
                    })
                  }
                  className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value={0}>0</option>
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="block text-[10.5px] font-bold text-slate-600">SD 1対回 反</span>
                <select
                  disabled={isLocked}
                  value={pattern.sdFace2}
                  onChange={(e) =>
                    applyFieldPatch({
                      sdFace2: parseInt(e.target.value, 10) as SdShotsFace2,
                    })
                  }
                  className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  {allowedSdF2.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {/* Section 2: 精度 (collapsible with inline summary, 2-col grid when open) */}
        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => setAccOpen((v) => !v)}
            className="w-full px-3 py-1.5 bg-slate-50 flex items-center justify-between gap-2 text-xs font-extrabold text-slate-900"
          >
            <span>精度</span>
            <div className="flex items-center gap-1.5 min-w-0">
              {!accOpen && (
                <span className="font-mono text-[10px] font-bold text-slate-500 truncate">
                  水平{pattern.hzDiffTolSec}″ 倍角{pattern.doubleAngleTolSec}″ 観測{pattern.obsDiffTolSec}″ 距離{pattern.inSetDistTolMm}mm
                </span>
              )}
              {accOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </div>
          </button>
          {accOpen && (
            <div className="p-2.5 border-t border-slate-200 grid grid-cols-2 gap-2 text-xs">
              {(
                [
                  {key: 'hzDiffTolSec', label: '水平較差', unit: '″'},
                  {key: 'doubleAngleTolSec', label: '倍角差', unit: '″'},
                  {key: 'obsDiffTolSec', label: '観測差', unit: '″'},
                  {key: 'vaConstTolSec', label: '高度定数差', unit: '″'},
                  {key: 'inSetDistTolMm', label: 'セット内較差', unit: 'mm'},
                  {key: 'betweenSetDistTolMm', label: 'セット間較差', unit: 'mm'},
                ] as const
              ).map((item) => (
                <label key={item.key} className="space-y-0.5">
                  <span className="block text-[10.5px] font-bold text-slate-600">
                    {item.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      disabled={isLocked}
                      value={pattern[item.key]}
                      onChange={(e) =>
                        applyFieldPatch({
                          [item.key]: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-8 w-full min-w-0 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    <span className="w-6 text-[10.5px] font-bold text-slate-500 shrink-0">
                      {item.unit}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Section 3: オプション (compact 3-way selector) */}
        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => setOptOpen((v) => !v)}
            className="w-full px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-extrabold text-slate-900"
          >
            <span>オプション</span>
            {optOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {optOpen && (
            <div className="p-2.5 space-y-1.5 text-xs">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {id: 'full_auto', title: '全自動対回'},
                    {id: 'auto_turn', title: '自動旋回'},
                    {id: 'manual', title: '手動'},
                  ] as const
                ).map((opt) => {
                  const selected = roundOption === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeRoundOption(opt.id)}
                      className={`h-9 rounded-lg border text-[11.5px] font-extrabold transition-colors ${
                        selected
                          ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.title}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10.5px] text-slate-600 leading-snug px-0.5">
                {roundOption === 'full_auto'
                  ? '1対回 反から旋回・反転・測距を自動で行います。'
                  : roundOption === 'auto_turn'
                  ? '1対回 反から旋回・反転を自動で行い、測距は手動です。'
                  : '反転・旋回・測距をすべて手動で行います。'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Next Button */}
      <div className="p-2 bg-white border-t border-slate-200 shrink-0">
        <button
          type="button"
          onClick={onNext}
          className="w-full min-h-[42px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-sm font-extrabold shadow-2xs"
        >
          {nextLabel ?? '次へ（器械設置）'}
        </button>
      </div>

      {/* パターン取込 Modal */}
      {showPicker && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[88dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden pb-safe"
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                className="text-xs font-bold text-slate-600 flex items-center gap-1"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>戻る</span>
              </button>
              <span className="text-sm font-extrabold text-slate-950">パターン取込</span>
              <button
                type="button"
                onClick={handleCommitPicker}
                className="px-3 py-1.5 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-xs font-extrabold"
              >
                OK
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scroll-touch divide-y divide-slate-200">
              {allPatterns.map((p) => {
                const selected = p.id === pickerSelectedId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPickerSelectedId(p.id)}
                    className={`w-full px-4 py-3 flex items-start gap-2.5 text-left transition-colors ${
                      selected ? 'bg-[#FEFCE8]' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        selected ? 'border-[#CA8A04]' : 'border-slate-300'
                      }`}
                    >
                      {selected && <span className="w-2 h-2 rounded-full bg-[#CA8A04]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-extrabold text-slate-900 truncate">
                          {p.name}
                        </span>
                        {!p.isPreset && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold">
                            カスタム
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        H:{p.hRounds}対回 ({getHorizontalCirclePositionsLabel(p.hRounds)}) · V:
                        {p.vRounds}対回 · SD:{p.sdFace1}/{p.sdFace2}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-500">
                        水平較差{p.hzDiffTolSec}″ / 倍角{p.doubleAngleTolSec}″ / 観測差
                        {p.obsDiffTolSec}″ / 高度{p.vaConstTolSec}″
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="px-3 py-2.5 bg-slate-50 border-t border-slate-200 grid grid-cols-3 gap-2 text-xs font-bold">
              <button
                type="button"
                onClick={() =>
                  setCustomEditor({
                    mode: 'add',
                    draft: {
                      ...BUILTIN_FIELDBOOK_PATTERNS[3],
                      id: `custom_${Date.now()}`,
                      name: 'カスタムパターン',
                      isPreset: false,
                    },
                  })
                }
                className="min-h-[38px] rounded-lg bg-white hover:bg-amber-50 border border-slate-300 text-slate-900 flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>追加</span>
              </button>
              <button
                type="button"
                disabled={!selectedPickerPattern || selectedPickerPattern.isPreset}
                onClick={() => {
                  if (!selectedPickerPattern || selectedPickerPattern.isPreset) return;
                  setCustomEditor({
                    mode: 'edit',
                    draft: {...selectedPickerPattern},
                  });
                }}
                className="min-h-[38px] rounded-lg bg-white hover:bg-amber-50 border border-slate-300 text-slate-900 disabled:opacity-40 flex items-center justify-center gap-1"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>訂正</span>
              </button>
              <button
                type="button"
                disabled={!selectedPickerPattern || selectedPickerPattern.isPreset}
                onClick={() => {
                  if (!selectedPickerPattern || selectedPickerPattern.isPreset) return;
                  setPendingDeletePattern(selectedPickerPattern);
                }}
                className="min-h-[38px] rounded-lg bg-white hover:bg-red-50 border border-slate-300 text-red-700 disabled:opacity-40 flex items-center justify-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>削除</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Pattern Add / Edit Modal */}
      {customEditor && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCustomEditor(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden pb-safe"
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCustomEditor(null)}
                className="p-1 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
              <span className="text-sm font-extrabold text-slate-950">
                {customEditor.mode === 'add' ? 'パターン追加' : 'パターン訂正'}
              </span>
              <button
                type="button"
                disabled={!customEditor.draft.name.trim()}
                onClick={handleSaveCustomEditor}
                className="px-3 py-1.5 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-xs font-extrabold disabled:opacity-40"
              >
                保存
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scroll-touch p-4 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">パターン名</span>
                <input
                  type="text"
                  value={customEditor.draft.name}
                  onChange={(e) =>
                    setCustomEditor((prev) =>
                      prev ? {...prev, draft: {...prev.draft, name: e.target.value}} : prev
                    )
                  }
                  placeholder="例: テストパターン"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-bold text-slate-900"
                />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">H対回数</span>
                  <select
                    value={customEditor.draft.hRounds}
                    onChange={(e) => {
                      const h = parseFloat(e.target.value) as HorizontalRoundsCount;
                      setCustomEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: {
                                ...prev.draft,
                                hRounds: h,
                                ...(h === 0.5 ? {vRounds: 0.5} : {}),
                              },
                            }
                          : prev
                      );
                    }}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-bold"
                  >
                    <option value={0.5}>0.5対回</option>
                    <option value={1}>1対回</option>
                    <option value={2}>2対回</option>
                    <option value={3}>3対回</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">V対回数</span>
                  <select
                    disabled={customEditor.draft.hRounds === 0.5}
                    value={customEditor.draft.vRounds}
                    onChange={(e) =>
                      setCustomEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: {
                                ...prev.draft,
                                vRounds: parseFloat(e.target.value) as VerticalRoundsCount,
                              },
                            }
                          : prev
                      )
                    }
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-bold disabled:bg-slate-100"
                  >
                    <option value={0.5}>0.5対回</option>
                    <option value={1}>1対回</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">SD 1対回 正</span>
                  <select
                    value={customEditor.draft.sdFace1}
                    onChange={(e) => {
                      const f1 = parseInt(e.target.value, 10) as SdShotsFace1;
                      const allowed = getAllowedSdFace2Options(f1);
                      setCustomEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: {
                                ...prev.draft,
                                sdFace1: f1,
                                sdFace2: allowed.includes(prev.draft.sdFace2)
                                  ? prev.draft.sdFace2
                                  : allowed[allowed.length - 1],
                              },
                            }
                          : prev
                      );
                    }}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold"
                  >
                    <option value={0}>0</option>
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={4}>4</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-slate-700">SD 1対回 反</span>
                  <select
                    value={customEditor.draft.sdFace2}
                    onChange={(e) =>
                      setCustomEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              draft: {
                                ...prev.draft,
                                sdFace2: parseInt(e.target.value, 10) as SdShotsFace2,
                              },
                            }
                          : prev
                      )
                    }
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold"
                  >
                    {getAllowedSdFace2Options(customEditor.draft.sdFace1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2.5">
                {(
                  [
                    {key: 'hzDiffTolSec', label: '水平較差 (″)'},
                    {key: 'doubleAngleTolSec', label: '倍角差 (″)'},
                    {key: 'obsDiffTolSec', label: '観測差 (″)'},
                    {key: 'vaConstTolSec', label: '高度定数差 (″)'},
                    {key: 'inSetDistTolMm', label: 'セット内較差 (mm)'},
                    {key: 'betweenSetDistTolMm', label: 'セット間較差 (mm)'},
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="space-y-1">
                    <span className="font-bold text-slate-700">{item.label}</span>
                    <input
                      type="number"
                      min={0}
                      value={customEditor.draft[item.key]}
                      onChange={(e) =>
                        setCustomEditor((prev) =>
                          prev
                            ? {
                                ...prev,
                                draft: {
                                  ...prev.draft,
                                  [item.key]: Math.max(0, Number(e.target.value) || 0),
                                },
                              }
                            : prev
                        )
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono font-bold"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={showEditUnlockConfirm}
        title="編集状態に切り替えますか？"
        description="編集状態に切り替えるとパターン名が保持されなくなります。"
        confirmLabel="はい"
        cancelLabel="いいえ"
        onConfirm={handleUnlockEdit}
        onCancel={() => setShowEditUnlockConfirm(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeletePattern)}
        title="選択されているパターンを削除しますか？"
        description={
          pendingDeletePattern
            ? `「${pendingDeletePattern.name}」を削除します。削除後元に戻すことはできません。`
            : undefined
        }
        confirmLabel="はい"
        cancelLabel="いいえ"
        onConfirm={handleConfirmDeleteCustom}
        onCancel={() => setPendingDeletePattern(null)}
      />
    </div>
  );
};
