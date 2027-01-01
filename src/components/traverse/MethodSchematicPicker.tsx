import React from 'react';
import type {TraverseMethod} from '../../types/survey';

export type SchematicRole = 'start' | 'bs' | 'lastPoint' | 'end' | 'closingBs';

export interface MethodSchematicPickerProps {
  method: TraverseMethod;
  lastStationBacksight: boolean;
  startName?: string;
  bsName?: string;
  lastPointName?: string;
  endName?: string;
  closingBsName?: string;
  /** Optional intermediate route node names (excluding start & end) to preview on diagram */
  midNames?: string[];
  onTapRole: (role: SchematicRole) => void;
}

const COLORS = {
  route: '#0F766E',
  dashed: '#64748B',
  angle: '#D97706',
  controlStroke: '#047857',
  controlFill: '#ECFDF5',
  startStroke: '#2563EB',
  startFill: '#DBEAFE',
  bsStroke: '#059669',
  bsFill: '#D1FAE5',
  endStroke: '#E11D48',
  endFill: '#FFE4E6',
  foreStroke: '#7C3AED',
  foreFill: '#EDE9FE',
  travStroke: '#DB2777',
  travFill: '#FCE7F3',
  extStroke: '#475569',
  extFill: '#F1F5F9',
  text: '#0F172A',
  muted: '#64748B',
};

const shortName = (name: string | undefined, fallback: string) => {
  const s = (name ?? '').trim();
  if (!s) return fallback;
  return s.length > 8 ? `${s.slice(0, 7)}…` : s;
};

interface ClickableTriangleProps {
  cx: number;
  cy: number;
  roleLabel: string;
  pointName: string | undefined;
  fallback: string;
  stroke: string;
  fill: string;
  labelPos?: 'bottom' | 'top' | 'left' | 'right';
  onClick: () => void;
}

const ClickableTriangle: React.FC<ClickableTriangleProps> = ({
  cx,
  cy,
  roleLabel,
  pointName,
  fallback,
  stroke,
  fill,
  labelPos = 'bottom',
  onClick,
}) => {
  const hasName = Boolean(pointName && pointName.trim());
  const tx = labelPos === 'left' ? cx - 14 : labelPos === 'right' ? cx + 14 : cx;
  const ty = labelPos === 'top' ? cy - 22 : labelPos === 'bottom' ? cy + 20 : cy - 2;
  const anchor = labelPos === 'left' ? 'end' : labelPos === 'right' ? 'start' : 'middle';

  return (
    <g
      onClick={onClick}
      className="cursor-pointer group"
      role="button"
      tabIndex={0}
      aria-label={`${roleLabel}を選択`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <circle cx={cx} cy={cy} r={22} fill="transparent" />
      <circle
        cx={cx}
        cy={cy}
        r={13}
        fill={hasName ? fill : '#FEF3C7'}
        opacity={hasName ? 0.85 : 0.95}
        stroke={hasName ? stroke : '#D97706'}
        strokeWidth="1.5"
        strokeDasharray={hasName ? undefined : '3 2'}
      />
      <polygon
        points={`${cx},${cy - 8.5} ${cx - 8},${cy + 6.5} ${cx + 8},${cy + 6.5}`}
        fill="#FFFFFF"
        stroke={stroke}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <text
        x={tx}
        y={ty}
        textAnchor={anchor}
        fontSize="10"
        fontWeight="800"
        fill={stroke}
        stroke="#FFFFFF"
        strokeWidth="3"
        style={{paintOrder: 'stroke'}}
      >
        {roleLabel}
      </text>
      <text
        x={tx}
        y={ty + 12}
        textAnchor={anchor}
        fontSize="10.5"
        fontWeight="900"
        fill={hasName ? COLORS.text : '#B45309'}
        stroke="#FFFFFF"
        strokeWidth="3"
        style={{paintOrder: 'stroke'}}
        className="font-mono"
      >
        {shortName(pointName, fallback)}
      </text>
    </g>
  );
};

interface ClickableSquareProps {
  cx: number;
  cy: number;
  roleLabel: string;
  pointName: string | undefined;
  fallback: string;
  stroke: string;
  fill: string;
  labelPos?: 'left' | 'right' | 'bottom';
  onClick: () => void;
}

const ClickableSquare: React.FC<ClickableSquareProps> = ({
  cx,
  cy,
  roleLabel,
  pointName,
  fallback,
  stroke,
  fill,
  labelPos = 'right',
  onClick,
}) => {
  const hasName = Boolean(pointName && pointName.trim());
  const tx = labelPos === 'left' ? cx - 14 : labelPos === 'right' ? cx + 14 : cx;
  const ty = labelPos === 'bottom' ? cy + 21 : cy - 2;
  const anchor = labelPos === 'left' ? 'end' : labelPos === 'right' ? 'start' : 'middle';

  return (
    <g
      onClick={onClick}
      className="cursor-pointer"
      role="button"
      tabIndex={0}
      aria-label={`${roleLabel}を選択`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <circle cx={cx} cy={cy} r={22} fill="transparent" />
      <circle
        cx={cx}
        cy={cy}
        r={13}
        fill={hasName ? fill : '#FEF3C7'}
        stroke={hasName ? stroke : '#D97706'}
        strokeWidth="1.5"
        strokeDasharray={hasName ? undefined : '3 2'}
      />
      <rect
        x={cx - 6.5}
        y={cy - 6.5}
        width={13}
        height={13}
        rx={1.5}
        fill="#FFFFFF"
        stroke={stroke}
        strokeWidth="2"
      />
      <text
        x={tx}
        y={ty}
        textAnchor={anchor}
        fontSize="10"
        fontWeight="800"
        fill={stroke}
        stroke="#FFFFFF"
        strokeWidth="3"
        style={{paintOrder: 'stroke'}}
      >
        {roleLabel}
      </text>
      <text
        x={tx}
        y={ty + 12}
        textAnchor={anchor}
        fontSize="10.5"
        fontWeight="900"
        fill={hasName ? COLORS.text : '#B45309'}
        stroke="#FFFFFF"
        strokeWidth="3"
        style={{paintOrder: 'stroke'}}
        className="font-mono"
      >
        {shortName(pointName, fallback)}
      </text>
    </g>
  );
};

interface TravNodeProps {
  cx: number;
  cy: number;
  label: string;
  labelPos?: 'top' | 'bottom' | 'left' | 'right';
}

const TravNode: React.FC<TravNodeProps> = ({cx, cy, label, labelPos = 'top'}) => {
  const tx = labelPos === 'left' ? cx - 10 : labelPos === 'right' ? cx + 10 : cx;
  const ty = labelPos === 'top' ? cy - 10 : labelPos === 'bottom' ? cy + 17 : cy + 4;
  const anchor = labelPos === 'left' ? 'end' : labelPos === 'right' ? 'start' : 'middle';
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r={5.5} fill={COLORS.travFill} stroke={COLORS.travStroke} strokeWidth="2" />
      <text
        x={tx}
        y={ty}
        textAnchor={anchor}
        fontSize="10.5"
        fontWeight="800"
        fill={COLORS.travStroke}
        stroke="#FFFFFF"
        strokeWidth="3"
        style={{paintOrder: 'stroke'}}
        className="font-mono"
      >
        {shortName(label, label)}
      </text>
    </g>
  );
};

/**
 * Interactive schematic overview of each traverse method modeled after standard survey field diagrams.
 * Tapping any known/reference point node opens map-pick directly for that role.
 */
export const MethodSchematicPicker: React.FC<MethodSchematicPickerProps> = ({
  method,
  lastStationBacksight,
  startName,
  bsName,
  lastPointName,
  endName,
  closingBsName,
  midNames = [],
  onTapRole,
}) => {
  const t1 = midNames[0] || 'T1';
  const t2 = midNames[1] || 'T2';
  const t3 = midNames[2] || 'T3';
  const t4 = midNames[3] || 'T4';

  const arrow = (id: string, x1: number, y1: number, x2: number, y2: number, dashed = false, color = COLORS.route) => (
    <line
      key={id}
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={color}
      strokeWidth={dashed ? 1.8 : 2.3}
      strokeDasharray={dashed ? '5 4' : undefined}
      markerEnd={dashed ? 'url(#sch-arr-dash)' : 'url(#sch-arr-solid)'}
    />
  );

  const caption =
    method === 'closed'
      ? lastStationBacksight
        ? '始点（T1）の座標と、最終点（T4）への初期方向角で閉合計算します'
        : '始点（T1）と外部後視点（N1）の座標（または方向角）と閉合角で計算します'
      : method === 'open'
      ? '始点（T1）と後視点（N1）から、電子野帳の観測を順につなぎます'
      : method === 'connecting'
      ? '基準点4点（後視B1・始点B2・終点B3・前視B4）で角点検つき結合計算'
      : method === 'two_point'
      ? '始点（B1）と終点（B2）の2点で向きと距離を合わせます（最初の角は対象外）'
      : method === 'three_point'
      ? '後視B1・始点B2・終点B3で計算します（終点の前視・終端角なし）'
      : '始点（T1）と後視点（N1）を固定して、各観測点へ放射展開します';

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold text-slate-800">
          概略図（各点をタップして平面図で選択）
        </span>
        <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">
          破線: 方向確認 / 実線: 計算路線
        </span>
      </div>

      <svg viewBox="0 0 360 156" className="w-full h-auto block bg-[#FCFCFA]">
        <defs>
          <marker id="sch-arr-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={COLORS.route} />
          </marker>
          <marker id="sch-arr-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={COLORS.dashed} />
          </marker>
        </defs>

        {method === 'closed' && (
          <>
            <text x="180" y="16" textAnchor="middle" fontSize="10" fontWeight="800" fill={COLORS.route}>
              {lastStationBacksight ? '基本例：最終点を後視にしてT2を見る' : '外部後視：N1を後視にして出発（閉合角あり）'}
            </text>
            {/* Route loop */}
            {arrow('c1', 96, 98, 96, 46)}
            {arrow('c2', 102, 40, 258, 40)}
            {arrow('c3', 264, 46, 264, 98)}
            {arrow('c4', 252, 106, 108, 106)}
            {/* Reference dashed line */}
            {lastStationBacksight ? (
              <>
                {arrow('c-ref', 110, 114, 248, 114, true, COLORS.dashed)}
                <text x="180" y="128" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={COLORS.muted}>
                  初期方向（始点→最終点）
                </text>
                <path
                  d="M 106 106 A 14 14 0 1 0 96 92"
                  fill="none"
                  stroke={COLORS.angle}
                  strokeWidth="1.8"
                />
              </>
            ) : (
              arrow('c-ext', 84, 106, 42, 106, true, COLORS.dashed)
            )}
            <TravNode cx={96} cy={40} label={midNames[0] || 'T2'} labelPos="top" />
            <TravNode cx={264} cy={40} label={midNames[1] || 'T3'} labelPos="top" />
            <ClickableTriangle
              cx={96}
              cy={106}
              roleLabel="始点"
              pointName={startName}
              fallback="未選択"
              stroke={COLORS.startStroke}
              fill={COLORS.startFill}
              labelPos="bottom"
              onClick={() => onTapRole('start')}
            />
            {lastStationBacksight ? (
              <ClickableTriangle
                cx={264}
                cy={106}
                roleLabel="最終点(後)"
                pointName={lastPointName}
                fallback="未登録可"
                stroke={COLORS.bsStroke}
                fill={COLORS.bsFill}
                labelPos="bottom"
                onClick={() => onTapRole('lastPoint')}
              />
            ) : (
              <>
                <TravNode cx={264} cy={106} label={midNames[2] || 'T4'} labelPos="right" />
                <ClickableSquare
                  cx={32}
                  cy={106}
                  roleLabel="後視"
                  pointName={bsName}
                  fallback="未選択"
                  stroke={COLORS.bsStroke}
                  fill={COLORS.bsFill}
                  labelPos="bottom"
                  onClick={() => onTapRole('bs')}
                />
              </>
            )}
            <text x="180" y="76" textAnchor="middle" fontSize="10.5" fontWeight="800" fill={COLORS.route}>
              一周して始点へ
            </text>
          </>
        )}

        {method === 'open' && (
          <>
            <text x="195" y="100" textAnchor="middle" fontSize="10" fontWeight="800" fill={COLORS.route}>
              初期座標と初期方向から進む
            </text>
            {arrow('o-bs', 62, 92, 62, 120, true, COLORS.dashed)}
            {arrow('o1', 62, 74, 62, 42)}
            {arrow('o2', 68, 36, 212, 36)}
            {arrow('o3', 218, 42, 218, 70)}
            {arrow('o4', 224, 76, 300, 40)}
            <ClickableTriangle
              cx={62}
              cy={82}
              roleLabel="始点"
              pointName={startName}
              fallback="未選択"
              stroke={COLORS.startStroke}
              fill={COLORS.startFill}
              labelPos="right"
              onClick={() => onTapRole('start')}
            />
            <ClickableSquare
              cx={62}
              cy={128}
              roleLabel="後視"
              pointName={bsName}
              fallback="未選択"
              stroke={COLORS.bsStroke}
              fill={COLORS.bsFill}
              labelPos="right"
              onClick={() => onTapRole('bs')}
            />
            <TravNode cx={62} cy={36} label={t1} labelPos="top" />
            <TravNode cx={218} cy={36} label={t2} labelPos="top" />
            <TravNode cx={218} cy={76} label={t3} labelPos="bottom" />
            <TravNode cx={308} cy={36} label={t4} labelPos="top" />
          </>
        )}

        {method === 'connecting' && (
          <>
            {arrow('cn-bs', 64, 96, 64, 122, true, COLORS.dashed)}
            {arrow('cn1', 64, 76, 64, 42)}
            {arrow('cn2', 70, 36, 174, 36)}
            {arrow('cn3', 180, 42, 180, 80)}
            {arrow('cn4', 186, 86, 286, 86)}
            {arrow('cn-fore', 298, 74, 298, 44, true, COLORS.foreStroke)}
            <ClickableTriangle
              cx={64}
              cy={86}
              roleLabel="始点"
              pointName={startName}
              fallback="未選択"
              stroke={COLORS.startStroke}
              fill={COLORS.startFill}
              labelPos="left"
              onClick={() => onTapRole('start')}
            />
            <ClickableTriangle
              cx={64}
              cy={128}
              roleLabel="後視"
              pointName={bsName}
              fallback="未選択"
              stroke={COLORS.bsStroke}
              fill={COLORS.bsFill}
              labelPos="right"
              onClick={() => onTapRole('bs')}
            />
            <TravNode cx={64} cy={36} label={t1} labelPos="top" />
            <TravNode cx={180} cy={36} label={t2} labelPos="top" />
            <TravNode cx={180} cy={86} label={t3} labelPos="bottom" />
            <ClickableTriangle
              cx={298}
              cy={86}
              roleLabel="終点"
              pointName={endName}
              fallback="未選択"
              stroke={COLORS.endStroke}
              fill={COLORS.endFill}
              labelPos="bottom"
              onClick={() => onTapRole('end')}
            />
            <ClickableTriangle
              cx={298}
              cy={34}
              roleLabel="前視"
              pointName={closingBsName}
              fallback="未選択"
              stroke={COLORS.foreStroke}
              fill={COLORS.foreFill}
              labelPos="right"
              onClick={() => onTapRole('closingBs')}
            />
          </>
        )}

        {method === 'two_point' && (
          <>
            <text x="275" y="64" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={COLORS.angle}>
              最初の角は対象外
            </text>
            {arrow('tp1', 64, 80, 64, 42)}
            {arrow('tp2', 70, 36, 174, 36)}
            {arrow('tp3', 180, 42, 180, 82)}
            {arrow('tp4', 186, 88, 286, 88)}
            <ClickableTriangle
              cx={64}
              cy={88}
              roleLabel="始点"
              pointName={startName}
              fallback="未選択"
              stroke={COLORS.startStroke}
              fill={COLORS.startFill}
              labelPos="bottom"
              onClick={() => onTapRole('start')}
            />
            <TravNode cx={64} cy={36} label={t1} labelPos="top" />
            <TravNode cx={180} cy={36} label={t2} labelPos="top" />
            <TravNode cx={180} cy={88} label={t3} labelPos="bottom" />
            <ClickableTriangle
              cx={298}
              cy={88}
              roleLabel="終点"
              pointName={endName}
              fallback="未選択"
              stroke={COLORS.endStroke}
              fill={COLORS.endFill}
              labelPos="bottom"
              onClick={() => onTapRole('end')}
            />
          </>
        )}

        {method === 'three_point' && (
          <>
            <text x="260" y="20" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={COLORS.muted}>
              終点の前視・終端角なし
            </text>
            {arrow('3p-bs', 64, 96, 64, 122, true, COLORS.dashed)}
            {arrow('3p1', 64, 76, 64, 42)}
            {arrow('3p2', 70, 36, 174, 36)}
            {arrow('3p3', 180, 42, 180, 80)}
            {arrow('3p4', 186, 86, 286, 86)}
            <ClickableTriangle
              cx={64}
              cy={86}
              roleLabel="始点"
              pointName={startName}
              fallback="未選択"
              stroke={COLORS.startStroke}
              fill={COLORS.startFill}
              labelPos="left"
              onClick={() => onTapRole('start')}
            />
            <ClickableTriangle
              cx={64}
              cy={128}
              roleLabel="後視"
              pointName={bsName}
              fallback="未選択"
              stroke={COLORS.bsStroke}
              fill={COLORS.bsFill}
              labelPos="right"
              onClick={() => onTapRole('bs')}
            />
            <TravNode cx={64} cy={36} label={t1} labelPos="top" />
            <TravNode cx={180} cy={36} label={t2} labelPos="top" />
            <TravNode cx={180} cy={86} label={t3} labelPos="bottom" />
            <ClickableTriangle
              cx={298}
              cy={86}
              roleLabel="終点"
              pointName={endName}
              fallback="未選択"
              stroke={COLORS.endStroke}
              fill={COLORS.endFill}
              labelPos="bottom"
              onClick={() => onTapRole('end')}
            />
          </>
        )}

        {method === 'radial' && (
          <>
            <text x="235" y="128" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={COLORS.muted}>
              毎行：器械点＝始点・後視＝後視点
            </text>
            {arrow('r-bs', 74, 92, 74, 120, true, COLORS.dashed)}
            {arrow('r1', 74, 72, 74, 34)}
            {arrow('r2', 84, 76, 280, 34)}
            {arrow('r3', 84, 82, 280, 82)}
            <ClickableTriangle
              cx={74}
              cy={82}
              roleLabel="始点"
              pointName={startName}
              fallback="未選択"
              stroke={COLORS.startStroke}
              fill={COLORS.startFill}
              labelPos="left"
              onClick={() => onTapRole('start')}
            />
            <ClickableSquare
              cx={74}
              cy={128}
              roleLabel="後視"
              pointName={bsName}
              fallback="未選択"
              stroke={COLORS.bsStroke}
              fill={COLORS.bsFill}
              labelPos="right"
              onClick={() => onTapRole('bs')}
            />
            <TravNode cx={74} cy={28} label={t1} labelPos="right" />
            <TravNode cx={288} cy={30} label={t2} labelPos="right" />
            <TravNode cx={288} cy={82} label={t3} labelPos="right" />
          </>
        )}
      </svg>

      <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
        <div className="flex items-center gap-2.5 font-bold text-slate-600">
          <span className="inline-flex items-center gap-1">
            <svg width="11" height="10" viewBox="0 0 11 10" aria-hidden="true">
              <polygon points="5.5,1 10,9 1,9" fill="#FFFFFF" stroke="#047857" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
            基準点
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-pink-600 bg-pink-100" />
            トラバース点
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 border-2 border-slate-600 bg-slate-100" />
            外部後視
          </span>
        </div>
        <span className="font-bold text-slate-700">{caption}</span>
      </div>
    </div>
  );
};
