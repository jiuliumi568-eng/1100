import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MapPin,
  Square,
  Trash2,
} from 'lucide-react';
import type {SurveyPoint} from '../../types/survey';
import {GIS_PALETTE} from '../../utils/gisExchange';
import {formatDmsText} from '../../utils/traverseCalc';
import type {DatedObsEdge, FieldbookDateSummary} from '../../utils/traverseRouteBuilder';

export interface TraverseObsSelectorProps {
  summaries: FieldbookDateSummary[];
  allEdges: DatedObsEdge[];
  knownPoints: SurveyPoint[];
  selectedEdgeIds: string[];
  onChangeSelectedEdgeIds: (nextIds: string[]) => void;
  /** Opens the full-screen plan map to confirm selected points, colors, visibility, and radiation rays. */
  onOpenPlanPreview?: () => void;
  /** Kept for compatibility with callers; no longer used now that selecting a date opens its station screen. */
  defaultExpandedAll?: boolean;
  /** Compact mode when rendered inside a modal. */
  compact?: boolean;
}

type SourceFilter = 'all' | 'round' | 'obs';

export const TraverseObsSelector: React.FC<TraverseObsSelectorProps> = ({
  summaries,
  allEdges,
  knownPoints,
  selectedEdgeIds,
  onChangeSelectedEdgeIds,
  onOpenPlanPreview,
  compact = false,
}) => {
  // Null = Step 1 (choose observation date); string = Step 2 (station-by-station selector for that date)
  const [activeDateKey, setActiveDateKey] = useState<string | null>(() =>
    summaries.length === 1 ? summaries[0].dateKey : null
  );
  const [activeStationName, setActiveStationName] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const stationChipRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const obsListRef = useRef<HTMLDivElement | null>(null);

  const selectedSet = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds]);

  const knownNameSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of knownPoints) {
      if (p.name) s.add(p.name);
    }
    return s;
  }, [knownPoints]);

  const edgesByDate = useMemo(() => {
    const map = new Map<string, DatedObsEdge[]>();
    for (const e of allEdges) {
      const arr = map.get(e.dateKey) ?? [];
      arr.push(e);
      map.set(e.dateKey, arr);
    }
    return map;
  }, [allEdges]);

  // Global consistent color assignment per station (matching TraverseObsPlanModal palette)
  const stationColorMap = useMemo(() => {
    const names = Array.from(
      new Set(allEdges.map((e) => e.stationName).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'ja'));
    const m = new Map<string, string>();
    names.forEach((n, idx) => m.set(n, GIS_PALETTE[idx % GIS_PALETTE.length]));
    return m;
  }, [allEdges]);

  const selectedPointNames = useMemo(() => {
    const names = new Set<string>();
    for (const e of allEdges) {
      if (!selectedSet.has(e.id)) continue;
      if (e.stationName) names.add(e.stationName);
      if (e.backsightName) names.add(e.backsightName);
      if (e.toName) names.add(e.toName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ja'));
  }, [allEdges, selectedSet]);

  const activeSummary = activeDateKey
    ? summaries.find((s) => s.dateKey === activeDateKey) ?? null
    : null;

  const activeDateEdges = useMemo(
    () => (activeDateKey ? edgesByDate.get(activeDateKey) ?? [] : []),
    [activeDateKey, edgesByDate]
  );

  // Station groups inside the currently selected observation date
  const dateStations = useMemo(() => {
    const map = new Map<string, DatedObsEdge[]>();
    for (const e of activeDateEdges) {
      if (!e.stationName) continue;
      const arr = map.get(e.stationName) ?? [];
      arr.push(e);
      map.set(e.stationName, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'ja'))
      .map(([stationName, edges]) => ({
        stationName,
        edges,
        color: stationColorMap.get(stationName) ?? '#0284C7',
        backsightNames: Array.from(
          new Set(edges.map((e) => e.backsightName).filter((b): b is string => Boolean(b)))
        ),
        selectedCount: edges.filter((e) => selectedSet.has(e.id)).length,
        hasRound: edges.some((e) => e.source === 'round'),
        hasObs: edges.some((e) => e.source === 'obs'),
      }));
  }, [activeDateEdges, stationColorMap, selectedSet]);

  const effectiveStation = useMemo(() => {
    if (dateStations.length === 0) return null;
    return (
      dateStations.find((st) => st.stationName === activeStationName) ?? dateStations[0]
    );
  }, [dateStations, activeStationName]);

  const effectiveStationIndex = useMemo(() => {
    if (!effectiveStation) return -1;
    return dateStations.findIndex((st) => st.stationName === effectiveStation.stationName);
  }, [dateStations, effectiveStation]);

  const selectStationByName = (name: string) => {
    setActiveStationName(name);
    setSourceFilter('all');
    if (obsListRef.current) {
      obsListRef.current.scrollTo({top: 0, behavior: 'smooth'});
    }
  };

  const stepStation = (delta: -1 | 1) => {
    if (dateStations.length <= 1 || effectiveStationIndex < 0) return;
    const nextIdx = Math.min(
      dateStations.length - 1,
      Math.max(0, effectiveStationIndex + delta)
    );
    if (nextIdx !== effectiveStationIndex) {
      selectStationByName(dateStations[nextIdx].stationName);
    }
  };

  useEffect(() => {
    const name = effectiveStation?.stationName;
    if (!name) return;
    const el = stationChipRefs.current.get(name);
    if (el) {
      el.scrollIntoView({inline: 'center', block: 'nearest', behavior: 'smooth'});
    }
  }, [effectiveStation?.stationName, activeDateKey]);

  const openDateScreen = (dateKey: string) => {
    setActiveDateKey(dateKey);
    setSourceFilter('all');
    const edges = edgesByDate.get(dateKey) ?? [];
    const firstStation = Array.from(
      new Set(edges.map((e) => e.stationName).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'ja'))[0];
    setActiveStationName(firstStation ?? '');
  };

  const toggleEdge = (edgeId: string) => {
    if (selectedSet.has(edgeId)) {
      onChangeSelectedEdgeIds(selectedEdgeIds.filter((id) => id !== edgeId));
    } else {
      onChangeSelectedEdgeIds([...selectedEdgeIds, edgeId]);
    }
  };

  const toggleManyEdges = (ids: string[], checkAll: boolean) => {
    if (ids.length === 0) return;
    const next = new Set(selectedEdgeIds);
    for (const id of ids) {
      if (checkAll) next.add(id);
      else next.delete(id);
    }
    onChangeSelectedEdgeIds(Array.from(next));
  };

  return (
    <div className="space-y-2.5">
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
            <CalendarDays className="w-4 h-4 text-sky-700 shrink-0" />
            <span>
              {activeSummary
                ? '1. 器械点ごとに使う基準点・観測点を選択'
                : '1. 観測日を選択'}
            </span>
          </div>
          <span
            className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full border ${
              selectedEdgeIds.length > 0
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-slate-100 border-slate-300 text-slate-600'
            }`}
          >
            選択中 {selectedEdgeIds.length}辺 / {selectedPointNames.length}点
          </span>
        </div>
      )}

      {summaries.length === 0 ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-3 text-[11.5px] font-bold text-amber-900 leading-relaxed">
          電子野帳の観測データがまだありません。先に電子野帳で観測するか、下の計算方法を選んで手入力・確認用データで計算できます。
        </div>
      ) : !activeSummary ? (
        /* ========================= Step 1: 観測日を選択 ========================= */
        <div className="space-y-2">
          {summaries.map((summary) => {
            const rawDateEdges = edgesByDate.get(summary.dateKey) ?? [];
            const dateSelectedCount = rawDateEdges.filter((e) => selectedSet.has(e.id)).length;
            return (
              <button
                key={summary.dateKey}
                type="button"
                onClick={() => openDateScreen(summary.dateKey)}
                className={`w-full px-3.5 py-3 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                  dateSelectedCount > 0
                    ? 'border-sky-400 bg-sky-50/70 hover:bg-sky-50'
                    : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-mono font-extrabold text-slate-900 leading-tight">
                    {summary.label}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 mt-1 truncate">
                    対回{summary.roundEdgeCount} / 単観{summary.obsEdgeCount}
                    {summary.stationNames.length > 0
                      ? ` · 器械点 ${summary.stationNames.length}箇所（${summary.stationNames.join(', ')}）`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {dateSelectedCount > 0 && (
                    <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full bg-sky-700 text-white">
                      選択 {dateSelectedCount}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        /* ============= Step 2: 選択した観測日の器械点別 基準点・観測点選択画面 ============= */
        <div className="rounded-xl border border-sky-300 bg-white overflow-hidden">
          {/* Date Header with Back to Date List */}
          <div className="px-3 py-2 bg-sky-50 border-b border-sky-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {summaries.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActiveDateKey(null)}
                  className="min-h-[30px] px-2 rounded-lg border border-sky-300 bg-white hover:bg-sky-100 text-sky-900 text-[11px] font-extrabold flex items-center gap-0.5 shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>観測日</span>
                </button>
              )}
              <div className="min-w-0">
                <div className="text-xs font-mono font-extrabold text-slate-900 truncate">
                  {activeSummary.label}
                </div>
                <div className="text-[10px] font-bold text-slate-600 truncate">
                  器械点 {dateStations.length}箇所 · 選択{' '}
                  {activeDateEdges.filter((e) => selectedSet.has(e.id)).length}/{activeDateEdges.length}辺
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const dateIds = activeDateEdges.map((e) => e.id);
                const allSel =
                  dateIds.length > 0 && dateIds.every((id) => selectedSet.has(id));
                toggleManyEdges(dateIds, !allSel);
              }}
              className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[10.5px] font-extrabold text-slate-800 shrink-0"
            >
              {activeDateEdges.length > 0 && activeDateEdges.every((e) => selectedSet.has(e.id))
                ? 'この日全解除'
                : 'この日全選択'}
            </button>
          </div>

          {/* Station Selector Tabs with ◀ ▶ Buttons */}
          {dateStations.length > 0 && (
            <div
              className={`px-2.5 py-2 bg-slate-50 border-b border-slate-200 space-y-1.5 ${
                compact ? 'sticky top-0 z-10 shadow-xs' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold text-slate-600">
                <span className="truncate">
                  器械点を選んで、使う基準点・観測点にチェック
                </span>
                {dateStations.length > 1 && effectiveStationIndex >= 0 && (
                  <span className="font-mono font-extrabold text-sky-800 bg-sky-100 px-1.5 py-0.5 rounded shrink-0">
                    {effectiveStationIndex + 1}/{dateStations.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {dateStations.length > 1 && (
                  <button
                    type="button"
                    onClick={() => stepStation(-1)}
                    disabled={effectiveStationIndex <= 0}
                    aria-label="前の器械点"
                    title="前の器械点"
                    className="w-10 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 active:bg-slate-200 disabled:opacity-35 disabled:hover:bg-white text-slate-800 flex items-center justify-center shrink-0 shadow-2xs transition-colors"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scroll-touch-x snap-x snap-mandatory py-0.5 px-0.5">
                  {dateStations.map((st) => {
                    const isActive = effectiveStation?.stationName === st.stationName;
                    const stIsKnown = knownNameSet.has(st.stationName);
                    return (
                      <button
                        key={st.stationName}
                        ref={(el) => {
                          if (el) stationChipRefs.current.set(st.stationName, el);
                          else stationChipRefs.current.delete(st.stationName);
                        }}
                        type="button"
                        onClick={() => selectStationByName(st.stationName)}
                        className={`snap-center shrink-0 min-h-[40px] px-3 rounded-xl border text-[11.5px] font-mono font-extrabold flex items-center gap-1.5 transition-colors ${
                          isActive
                            ? 'text-white border-transparent shadow-sm'
                            : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100 active:bg-slate-200'
                        }`}
                        style={isActive ? {backgroundColor: st.color} : undefined}
                      >
                        {!isActive && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{backgroundColor: st.color}}
                          />
                        )}
                        <span>
                          {st.stationName}
                          {stIsKnown ? '(既)' : ''}
                        </span>
                        <span
                          className={`text-[10px] font-sans font-bold px-1.5 py-0.5 rounded-full ${
                            isActive
                              ? 'bg-white/25 text-white'
                              : st.selectedCount > 0
                              ? 'bg-sky-100 text-sky-900'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {st.selectedCount}/{st.edges.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {dateStations.length > 1 && (
                  <button
                    type="button"
                    onClick={() => stepStation(1)}
                    disabled={effectiveStationIndex >= dateStations.length - 1}
                    aria-label="次の器械点"
                    title="次の器械点"
                    className="w-10 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 active:bg-slate-200 disabled:opacity-35 disabled:hover:bg-white text-slate-800 flex items-center justify-center shrink-0 shadow-2xs transition-colors"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Active Station Detail & Observation Point Checklist */}
          {effectiveStation ? (() => {
            const filteredEdges = effectiveStation.edges.filter((e) => {
              if (sourceFilter === 'round') return e.source === 'round';
              if (sourceFilter === 'obs') return e.source === 'obs';
              return true;
            });
            const allFilteredChecked =
              filteredEdges.length > 0 && filteredEdges.every((e) => selectedSet.has(e.id));
            const stIsKnown = knownNameSet.has(effectiveStation.stationName);
            const hasBothSources = effectiveStation.hasRound && effectiveStation.hasObs;

            return (
              <div>
                {/* Active Station Sub-header + Toolbar */}
                <div className="px-3 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{backgroundColor: effectiveStation.color}}
                    />
                    <span className="text-xs font-mono font-extrabold text-slate-900 truncate">
                      器械点: {effectiveStation.stationName}
                    </span>
                    {stIsKnown && (
                      <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 shrink-0">
                        既知点
                      </span>
                    )}
                    {effectiveStation.backsightNames.length > 0 && (
                      <span className="text-[10.5px] font-bold text-slate-600 truncate">
                        後視: {effectiveStation.backsightNames.join('/')}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasBothSources && (
                      <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                        {(
                          [
                            {id: 'all', label: '全'},
                            {id: 'round', label: '対回'},
                            {id: 'obs', label: '単観'},
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSourceFilter(opt.id)}
                            className={`px-1.5 py-0.5 rounded transition-colors ${
                              sourceFilter === opt.id
                                ? 'bg-sky-700 text-white font-extrabold'
                                : 'text-slate-600 hover:bg-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={filteredEdges.length === 0}
                      onClick={() =>
                        toggleManyEdges(
                          filteredEdges.map((e) => e.id),
                          !allFilteredChecked
                        )
                      }
                      className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-sky-50 text-[10.5px] font-extrabold text-slate-800 disabled:opacity-45 shrink-0"
                    >
                      {allFilteredChecked ? '全解除' : '全選択'}
                    </button>
                  </div>
                </div>

                {/* Observation Rows */}
                {filteredEdges.length === 0 ? (
                  <div className="py-6 text-center text-[11px] font-bold text-slate-400">
                    該当する観測結果がありません
                  </div>
                ) : (
                  <div>
                    <div
                      ref={obsListRef}
                      className={
                        compact
                          ? 'divide-y divide-slate-100'
                          : 'divide-y divide-slate-100 max-h-[58dvh] sm:max-h-[440px] overflow-y-auto scroll-touch'
                      }
                    >
                      {filteredEdges.map((edge) => {
                        const checked = selectedSet.has(edge.id);
                        const toIsKnown = knownNameSet.has(edge.toName);
                        return (
                          <button
                            key={edge.id}
                            type="button"
                            onClick={() => toggleEdge(edge.id)}
                            className={`w-full min-h-[54px] px-3 py-3 flex items-center gap-3 text-left transition-colors ${
                              checked
                                ? 'bg-sky-50/90 active:bg-sky-100'
                                : 'bg-white active:bg-slate-100 hover:bg-slate-50'
                            }`}
                          >
                            {checked ? (
                              <CheckSquare className="w-5 h-5 text-sky-700 shrink-0" />
                            ) : (
                              <Square className="w-5 h-5 text-slate-300 shrink-0" />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-extrabold text-[13px] text-slate-900">
                                  {edge.toName}
                                </span>
                                <span className="text-[10.5px] font-mono text-slate-400">
                                  （{edge.stationName}→{edge.toName}）
                                </span>
                                {toIsKnown ? (
                                  <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                                    既知点
                                  </span>
                                ) : (
                                  <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800">
                                    新点候補
                                  </span>
                                )}
                                <span
                                  className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${
                                    edge.source === 'round'
                                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                                      : 'bg-slate-100 border-slate-200 text-slate-600'
                                  }`}
                                >
                                  {edge.sourceLabel}
                                </span>
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-600 mt-0.5">
                                水平角 {formatDmsText(edge.turnRad)} · HD {edge.hd.toFixed(3)} m
                                {edge.createdAt ? ` · ${edge.createdAt.slice(11, 16)}` : ''}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {!compact && filteredEdges.length > 6 && (
                      <div className="px-2.5 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[10.5px] font-bold text-slate-600">
                        <span>全 {filteredEdges.length} 件（上下スワイプで移動）</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              obsListRef.current?.scrollTo({top: 0, behavior: 'smooth'})
                            }
                            aria-label="リストの先頭へ"
                            className="min-h-[30px] px-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 active:bg-slate-200 flex items-center gap-0.5 text-slate-700"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>先頭</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              obsListRef.current?.scrollTo({
                                top: obsListRef.current.scrollHeight,
                                behavior: 'smooth',
                              })
                            }
                            aria-label="リストの末尾へ"
                            className="min-h-[30px] px-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 active:bg-slate-200 flex items-center gap-0.5 text-slate-700"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>末尾</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })() : (
            <div className="py-6 text-center text-[11px] font-bold text-slate-500">
              この日の観測データがありません
            </div>
          )}
        </div>
      )}

      {/* Selected Observation Points Summary + Open Plan Map Button */}
      {(selectedPointNames.length > 0 || (onOpenPlanPreview && allEdges.length > 0)) && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-3 py-2 space-y-2">
          {selectedPointNames.length > 0 && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-sky-950">
                  選択した観測点（{selectedPointNames.length}点）
                </span>
                <button
                  type="button"
                  onClick={() => onChangeSelectedEdgeIds([])}
                  className="text-[10.5px] font-bold text-slate-600 hover:text-red-700 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>すべて解除</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedPointNames.map((name) => {
                  const isKnown = knownNameSet.has(name);
                  return (
                    <span
                      key={name}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono font-extrabold border ${
                        isKnown
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : 'bg-white border-sky-300 text-sky-900'
                      }`}
                    >
                      <span>{isKnown ? '△' : '○'}</span>
                      <span>{name}</span>
                    </span>
                  );
                })}
              </div>
            </>
          )}

          {onOpenPlanPreview && (
            <button
              type="button"
              onClick={onOpenPlanPreview}
              className="w-full min-h-[38px] rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-2xs"
            >
              <MapPin className="w-4 h-4 shrink-0" />
              <span>選択点を平面図で確認</span>
            </button>
          )}
        </div>
      )}

      <div className="text-[10.5px] font-bold text-slate-500">
        ※ 観測点の選択はトラバース計算内でのみ使用し、観測元データは変更しません。
      </div>
    </div>
  );
};
