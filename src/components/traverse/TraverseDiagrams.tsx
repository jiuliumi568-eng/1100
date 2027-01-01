import React from 'react';
import type {TraverseMethod} from '../../types/survey';

/**
 * Crisp, high-contrast vector SVG diagrams for Traverse calculation.
 * Clean white surface, generous padding, zero text overlap, sharp at any DPI.
 */

const C = {
  bg: '#FFFFFF',
  grid: '#F1F5F9',
  route: '#0F766E',
  routeBg: '#CCFBF1',
  ref: '#64748B',
  angle: '#D97706',
  angleBg: '#FEF3C7',
  known: '#047857',
  knownFill: '#ECFDF5',
  start: '#1D4ED8',
  startFill: '#DBEAFE',
  end: '#E11D48',
  endFill: '#FFE4E6',
  fore: '#7C3AED',
  foreFill: '#EDE9FE',
  trav: '#BE185D',
  travFill: '#FCE7F3',
  ext: '#475569',
  extFill: '#F1F5F9',
  ink: '#0F172A',
  muted: '#475569',
};

const Defs: React.FC<{idPrefix: string}> = ({idPrefix}) => (
  <defs>
    <marker
      id={`${idPrefix}-route`}
      viewBox="0 0 10 10"
      refX="8.5"
      refY="5"
      markerWidth="6.5"
      markerHeight="6.5"
      orient="auto"
    >
      <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill={C.route} />
    </marker>
    <marker
      id={`${idPrefix}-ref`}
      viewBox="0 0 10 10"
      refX="8.5"
      refY="5"
      markerWidth="6"
      markerHeight="6"
      orient="auto"
    >
      <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill={C.ref} />
    </marker>
    <marker
      id={`${idPrefix}-angle`}
      viewBox="0 0 10 10"
      refX="8.5"
      refY="5"
      markerWidth="5.5"
      markerHeight="5.5"
      orient="auto"
    >
      <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill={C.angle} />
    </marker>
  </defs>
);

const HaloText: React.FC<{
  x: number;
  y: number;
  children: React.ReactNode;
  fill?: string;
  size?: number;
  weight?: number;
  anchor?: 'start' | 'middle' | 'end';
  mono?: boolean;
}> = ({
  x,
  y,
  children,
  fill = C.ink,
  size = 12,
  weight = 800,
  anchor = 'middle',
  mono = false,
}) => (
  <text
    x={x}
    y={y}
    textAnchor={anchor}
    fontSize={size}
    fontWeight={weight}
    fill={fill}
    stroke="#FFFFFF"
    strokeWidth={3.5}
    strokeLinejoin="round"
    style={{paintOrder: 'stroke'}}
    className={mono ? 'font-mono' : undefined}
  >
    {children}
  </text>
);

const KnownNode: React.FC<{
  cx: number;
  cy: number;
  label: string;
  role?: string;
  labelPos?: 'top' | 'bottom' | 'left' | 'right';
  stroke?: string;
  fill?: string;
}> = ({cx, cy, label, role, labelPos = 'bottom', stroke = C.known, fill = C.knownFill}) => {
  const tx = labelPos === 'left' ? cx - 15 : labelPos === 'right' ? cx + 15 : cx;
  const anchor = labelPos === 'left' ? 'end' : labelPos === 'right' ? 'start' : 'middle';
  const nameY =
    labelPos === 'top' ? cy - 16 : labelPos === 'bottom' ? cy + 22 : role ? cy - 1 : cy + 4;
  const roleY =
    labelPos === 'top' ? cy - 30 : labelPos === 'bottom' ? cy + 35 : cy + 12;

  return (
    <g>
      <polygon
        points={`${cx},${cy - 9.5} ${cx - 9},${cy + 7.5} ${cx + 9},${cy + 7.5}`}
        fill={fill}
        stroke={stroke}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <HaloText x={tx} y={nameY} anchor={anchor} fill={stroke} size={13} weight={900} mono>
        {label}
      </HaloText>
      {role && (
        <HaloText x={tx} y={roleY} anchor={anchor} fill={C.muted} size={10.5} weight={700}>
          {role}
        </HaloText>
      )}
    </g>
  );
};

const TravNode: React.FC<{
  cx: number;
  cy: number;
  label: string;
  role?: string;
  labelPos?: 'top' | 'bottom' | 'left' | 'right';
  highlight?: boolean;
}> = ({cx, cy, label, role, labelPos = 'top', highlight = false}) => {
  const tx = labelPos === 'left' ? cx - 12 : labelPos === 'right' ? cx + 12 : cx;
  const anchor = labelPos === 'left' ? 'end' : labelPos === 'right' ? 'start' : 'middle';
  const nameY =
    labelPos === 'top' ? cy - 12 : labelPos === 'bottom' ? cy + 22 : role ? cy - 1 : cy + 4;
  const roleY =
    labelPos === 'top' ? cy - 26 : labelPos === 'bottom' ? cy + 35 : cy + 12;

  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={highlight ? 7.5 : 6.5}
        fill={highlight ? C.startFill : C.travFill}
        stroke={highlight ? C.start : C.trav}
        strokeWidth="2.4"
      />
      <HaloText
        x={tx}
        y={nameY}
        anchor={anchor}
        fill={highlight ? C.start : C.trav}
        size={13}
        weight={900}
        mono
      >
        {label}
      </HaloText>
      {role && (
        <HaloText x={tx} y={roleY} anchor={anchor} fill={C.muted} size={10.5} weight={700}>
          {role}
        </HaloText>
      )}
    </g>
  );
};

const ExtBsNode: React.FC<{
  cx: number;
  cy: number;
  label: string;
  role?: string;
  labelPos?: 'top' | 'bottom' | 'left' | 'right';
}> = ({cx, cy, label, role, labelPos = 'bottom'}) => {
  const tx = labelPos === 'left' ? cx - 14 : labelPos === 'right' ? cx + 14 : cx;
  const anchor = labelPos === 'left' ? 'end' : labelPos === 'right' ? 'start' : 'middle';
  const nameY =
    labelPos === 'top' ? cy - 14 : labelPos === 'bottom' ? cy + 22 : role ? cy - 1 : cy + 4;
  const roleY =
    labelPos === 'top' ? cy - 28 : labelPos === 'bottom' ? cy + 35 : cy + 12;

  return (
    <g>
      <rect
        x={cx - 7}
        y={cy - 7}
        width="14"
        height="14"
        rx="2"
        fill={C.extFill}
        stroke={C.ext}
        strokeWidth="2.2"
      />
      <HaloText x={tx} y={nameY} anchor={anchor} fill={C.ext} size={13} weight={900} mono>
        {label}
      </HaloText>
      {role && (
        <HaloText x={tx} y={roleY} anchor={anchor} fill={C.muted} size={10.5} weight={700}>
          {role}
        </HaloText>
      )}
    </g>
  );
};

const LegendBar: React.FC = () => (
  <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-700">
    <div className="flex flex-wrap items-center gap-3">
      <span className="inline-flex items-center gap-1">
        <svg width="13" height="12" viewBox="0 0 13 12" aria-hidden="true">
          <polygon
            points="6.5,1.5 11.5,10.5 1.5,10.5"
            fill={C.knownFill}
            stroke={C.known}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
        既知点
      </span>
      <span className="inline-flex items-center gap-1">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <circle cx="6" cy="6" r="4.5" fill={C.travFill} stroke={C.trav} strokeWidth="1.8" />
        </svg>
        トラバース点
      </span>
      <span className="inline-flex items-center gap-1">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <rect
            x="1.5"
            y="1.5"
            width="9"
            height="9"
            rx="1.5"
            fill={C.extFill}
            stroke={C.ext}
            strokeWidth="1.8"
          />
        </svg>
        外部後視
      </span>
    </div>
    <div className="flex items-center gap-3 text-[10.5px] text-slate-600">
      <span className="inline-flex items-center gap-1">
        <span className="inline-block w-4 h-0.5 bg-teal-700 rounded" />
        計算路線
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="inline-block w-4 border-t-2 border-dashed border-slate-500" />
        方向基準
      </span>
    </div>
  </div>
);

export const MethodSchematicDiagram: React.FC<{
  method: TraverseMethod;
  lastStationBacksight: boolean;
}> = ({method, lastStationBacksight}) => {
  const id = `ms-${method}-${lastStationBacksight ? 'l' : 'e'}`;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <svg viewBox="0 0 380 205" className="w-full h-auto block bg-white">
        <Defs idPrefix={id} />
        {/* Subtle blueprint background dots/lines */}
        <line x1="16" y1="52" x2="364" y2="52" stroke={C.grid} strokeWidth="1" />
        <line x1="16" y1="104" x2="364" y2="104" stroke={C.grid} strokeWidth="1" />
        <line x1="16" y1="156" x2="364" y2="156" stroke={C.grid} strokeWidth="1" />

        {method === 'closed' && lastStationBacksight && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              基本例：最終点（T4）を後視にして T2 を見る
            </HaloText>
            {/* Initial direction dashed arrow */}
            <line
              x1="112"
              y1="154"
              x2="278"
              y2="154"
              stroke={C.ref}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            <HaloText x={195} y={175} fill={C.muted} size={11} weight={800}>
              初期方向角（始点 T1 → 最終点 T4）
            </HaloText>
            {/* Turn angle arc at T1 */}
            <path
              d="M 119 144 A 24 24 0 1 0 96 120"
              fill="none"
              stroke={C.angle}
              strokeWidth="2.5"
              markerEnd={`url(#${id}-angle)`}
            />
            <HaloText x={160} y={116} fill={C.angle} size={11} weight={900}>
              T1の角（1回のみ）
            </HaloText>
            {/* Route loop */}
            <line x1="96" y1="133" x2="96" y2="62" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="107" y1="50" x2="281" y2="50" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="292" y1="61" x2="292" y2="132" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="281" y1="144" x2="108" y2="144" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <HaloText x={194} y={92} fill={C.route} size={12.5} weight={900}>
              一周して始点へ戻る
            </HaloText>
            {/* Nodes */}
            <KnownNode cx={96} cy={144} label="T1" role="始点" labelPos="left" stroke={C.start} fill={C.startFill} />
            <TravNode cx={96} cy={50} label="T2" labelPos="left" />
            <TravNode cx={292} cy={50} label="T3" labelPos="right" />
            <TravNode cx={292} cy={144} label="T4" role="最終点" labelPos="right" />
          </>
        )}

        {method === 'closed' && !lastStationBacksight && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              外部後視：N1 を後視にして出発（閉合角あり）
            </HaloText>
            {/* Dashed external backsight */}
            <line
              x1="102"
              y1="144"
              x2="48"
              y2="144"
              stroke={C.ref}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            {/* Closing angle arc at T1 */}
            <path
              d="M 136 144 A 24 24 0 0 0 112 120"
              fill="none"
              stroke={C.angle}
              strokeWidth="2.5"
              markerEnd={`url(#${id}-angle)`}
            />
            <HaloText x={174} y={120} fill={C.angle} size={11} weight={900}>
              閉合角（T4→T2）
            </HaloText>
            {/* Route loop */}
            <line x1="112" y1="133" x2="112" y2="62" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="123" y1="50" x2="291" y2="50" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="302" y1="61" x2="302" y2="132" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="291" y1="144" x2="124" y2="144" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <HaloText x={207} y={92} fill={C.route} size={12.5} weight={900}>
              一周して始点へ戻る
            </HaloText>
            {/* Nodes */}
            <ExtBsNode cx={36} cy={144} label="N1" role="後視" labelPos="bottom" />
            <KnownNode cx={112} cy={144} label="T1" role="始点" labelPos="bottom" stroke={C.start} fill={C.startFill} />
            <TravNode cx={112} cy={50} label="T2" labelPos="left" />
            <TravNode cx={302} cy={50} label="T3" labelPos="right" />
            <TravNode cx={302} cy={144} label="T4" role="最終点" labelPos="right" />
          </>
        )}

        {method === 'open' && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              開放：始点と後視点から観測辺を順につなぐ
            </HaloText>
            {/* Dashed backsight */}
            <line
              x1="68"
              y1="124"
              x2="68"
              y2="160"
              stroke={C.ref}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            {/* Route */}
            <line x1="68" y1="101" x2="68" y2="62" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="79" y1="50" x2="213" y2="50" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="224" y1="61" x2="224" y2="112" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="234" y1="120" x2="314" y2="76" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <HaloText x={152} y={102} fill={C.muted} size={11} weight={800}>
              閉合点検なし（補正なし）
            </HaloText>
            <ExtBsNode cx={68} cy={172} label="N1" role="後視" labelPos="right" />
            <KnownNode cx={68} cy={112} label="T1" role="始点" labelPos="left" stroke={C.start} fill={C.startFill} />
            <TravNode cx={68} cy={50} label="T2" labelPos="right" />
            <TravNode cx={224} cy={50} label="T3" labelPos="right" />
            <TravNode cx={224} cy={124} label="T4" labelPos="bottom" />
            <TravNode cx={324} cy={70} label="T5" labelPos="top" />
          </>
        )}

        {method === 'connecting' && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              結合：基準点4点（後視・始点・終点・前視）で角点検つき
            </HaloText>
            {/* Dashed reference lines */}
            <line
              x1="74"
              y1="126"
              x2="74"
              y2="160"
              stroke={C.ref}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            <line
              x1="312"
              y1="104"
              x2="312"
              y2="68"
              stroke={C.fore}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            {/* Terminal angle arc at B3 */}
            <path
              d="M 284 116 A 26 26 0 0 1 312 88"
              fill="none"
              stroke={C.angle}
              strokeWidth="2.5"
              markerEnd={`url(#${id}-angle)`}
            />
            <HaloText x={262} y={84} fill={C.angle} size={10.5} weight={900}>
              終端角
            </HaloText>
            {/* Route */}
            <line x1="74" y1="104" x2="74" y2="62" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="85" y1="50" x2="181" y2="50" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="192" y1="61" x2="192" y2="105" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="203" y1="116" x2="299" y2="116" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <KnownNode cx={74} cy={172} label="B1" role="後視" labelPos="right" stroke={C.known} fill={C.knownFill} />
            <KnownNode cx={74} cy={116} label="B2" role="始点" labelPos="left" stroke={C.start} fill={C.startFill} />
            <TravNode cx={74} cy={50} label="T1" labelPos="right" />
            <TravNode cx={192} cy={50} label="T2" labelPos="right" />
            <TravNode cx={192} cy={116} label="T3" labelPos="bottom" />
            <KnownNode cx={312} cy={116} label="B3" role="終点" labelPos="bottom" stroke={C.end} fill={C.endFill} />
            <KnownNode cx={312} cy={54} label="B4" role="前視" labelPos="right" stroke={C.fore} fill={C.foreFill} />
          </>
        )}

        {method === 'two_point' && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              2点結合：始点と終点の2点で向きを合わせる
            </HaloText>
            {/* Dashed baseline B1 -> B2 */}
            <line
              x1="82"
              y1="138"
              x2="298"
              y2="138"
              stroke={C.ref}
              strokeWidth="1.8"
              strokeDasharray="5 5"
            />
            <HaloText x={190} y={160} fill={C.muted} size={10.5} weight={800}>
              両端の既知座標で全体を回転補正
            </HaloText>
            {/* Route */}
            <line x1="72" y1="126" x2="72" y2="66" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="83" y1="54" x2="181" y2="54" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="192" y1="65" x2="192" y2="112" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="203" y1="124" x2="298" y2="136" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <HaloText x={125} y={96} fill={C.angle} size={10.5} weight={900}>
              初辺の角は対象外
            </HaloText>
            <KnownNode cx={72} cy={138} label="B1" role="始点" labelPos="left" stroke={C.start} fill={C.startFill} />
            <TravNode cx={72} cy={54} label="T1" labelPos="left" />
            <TravNode cx={192} cy={54} label="T2" labelPos="right" />
            <TravNode cx={192} cy={124} label="T3" labelPos="top" />
            <KnownNode cx={308} cy={138} label="B2" role="終点" labelPos="right" stroke={C.end} fill={C.endFill} />
          </>
        )}

        {method === 'three_point' && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              3点結合：後視・始点・終点の3点（終端角なし）
            </HaloText>
            <line
              x1="74"
              y1="126"
              x2="74"
              y2="160"
              stroke={C.ref}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            <line x1="74" y1="104" x2="74" y2="62" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="85" y1="50" x2="181" y2="50" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="192" y1="61" x2="192" y2="105" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="203" y1="116" x2="299" y2="116" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <HaloText x={286} y={76} fill={C.muted} size={11} weight={800}>
              前視・終端角なし
            </HaloText>
            <KnownNode cx={74} cy={172} label="B1" role="後視" labelPos="right" stroke={C.known} fill={C.knownFill} />
            <KnownNode cx={74} cy={116} label="B2" role="始点" labelPos="left" stroke={C.start} fill={C.startFill} />
            <TravNode cx={74} cy={50} label="T1" labelPos="right" />
            <TravNode cx={192} cy={50} label="T2" labelPos="right" />
            <TravNode cx={192} cy={116} label="T3" labelPos="bottom" />
            <KnownNode cx={312} cy={116} label="B3" role="終点" labelPos="bottom" stroke={C.end} fill={C.endFill} />
          </>
        )}

        {method === 'radial' && (
          <>
            <HaloText x={190} y={21} fill={C.route} size={12.5} weight={900}>
              放射：器械点（T1）と後視（N1）を共通で各点へ観測
            </HaloText>
            <line
              x1="96"
              y1="126"
              x2="96"
              y2="160"
              stroke={C.ref}
              strokeWidth="2.2"
              strokeDasharray="6 4"
              markerEnd={`url(#${id}-ref)`}
            />
            <line x1="96" y1="104" x2="96" y2="56" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="106" y1="111" x2="276" y2="56" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <line x1="107" y1="116" x2="276" y2="116" stroke={C.route} strokeWidth="3" markerEnd={`url(#${id}-route)`} />
            <HaloText x={225} y={162} fill={C.muted} size={11} weight={800}>
              全辺とも器械点 T1・後視 N1 固定
            </HaloText>
            <ExtBsNode cx={96} cy={172} label="N1" role="後視" labelPos="right" />
            <KnownNode cx={96} cy={116} label="T1" role="始点" labelPos="left" stroke={C.start} fill={C.startFill} />
            <TravNode cx={96} cy={44} label="T2" labelPos="right" />
            <TravNode cx={288} cy={52} label="T3" labelPos="right" />
            <TravNode cx={288} cy={116} label="T4" labelPos="right" />
          </>
        )}
      </svg>
      <LegendBar />
    </div>
  );
};

export const TurnAngleDiagram: React.FC = () => (
  <svg viewBox="0 0 360 156" className="w-full h-auto block rounded-xl border border-slate-200 bg-white">
    <Defs idPrefix="hd-turn" />
    <line x1="160" y1="112" x2="62" y2="112" stroke={C.ref} strokeWidth="2.4" strokeDasharray="6 4" markerEnd="url(#hd-turn-ref)" />
    <line x1="160" y1="112" x2="262" y2="48" stroke={C.route} strokeWidth="3" markerEnd="url(#hd-turn-route)" />
    <path d="M 112 112 A 48 48 0 0 1 200 86" fill="none" stroke={C.angle} strokeWidth="3" markerEnd="url(#hd-turn-angle)" />
    <HaloText x={156} y={56} fill={C.angle} size={13} weight={900}>
      右回りの観測角
    </HaloText>
    <KnownNode cx={160} cy={112} label="器械点" labelPos="bottom" stroke={C.start} fill={C.startFill} />
    <ExtBsNode cx={50} cy={112} label="後視" labelPos="bottom" />
    <TravNode cx={274} cy={42} label="次点" labelPos="right" />
  </svg>
);

export const ClosingAngleDiagram: React.FC = () => (
  <svg viewBox="0 0 360 156" className="w-full h-auto block rounded-xl border border-slate-200 bg-white">
    <Defs idPrefix="hd-close" />
    <line x1="18" y1="80" x2="342" y2="80" stroke={C.grid} strokeWidth="1" />
    {/* Left: Closed lastPoint */}
    <text x="90" y="20" textAnchor="middle" fontSize="11.5" fontWeight="900" fill={C.route}>
      閉合（基本例）
    </text>
    <line x1="56" y1="116" x2="56" y2="54" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-close-route)" />
    <line x1="126" y1="116" x2="68" y2="116" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-close-route)" />
    <path d="M 80 116 A 24 24 0 1 0 56 92" fill="none" stroke={C.angle} strokeWidth="2.4" markerEnd="url(#hd-close-angle)" />
    <KnownNode cx={56} cy={116} label="T1" labelPos="left" stroke={C.start} fill={C.startFill} />
    <TravNode cx={56} cy={46} label="T2" labelPos="right" />
    <TravNode cx={132} cy={116} label="T4" labelPos="bottom" />
    {/* Divider */}
    <line x1="180" y1="18" x2="180" y2="142" stroke="#E2E8F0" strokeWidth="1.5" />
    {/* Right: Connecting terminal angle */}
    <text x="270" y="20" textAnchor="middle" fontSize="11.5" fontWeight="900" fill={C.route}>
      結合の終端角
    </text>
    <line x1="210" y1="116" x2="278" y2="116" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-close-route)" />
    <line x1="290" y1="106" x2="290" y2="56" stroke={C.fore} strokeWidth="2.2" strokeDasharray="5 4" markerEnd="url(#hd-close-ref)" />
    <path d="M 262 116 A 28 28 0 0 1 290 88" fill="none" stroke={C.angle} strokeWidth="2.4" markerEnd="url(#hd-close-angle)" />
    <TravNode cx={204} cy={116} label="T3" labelPos="bottom" />
    <KnownNode cx={290} cy={116} label="B3" labelPos="right" stroke={C.end} fill={C.endFill} />
    <KnownNode cx={290} cy={46} label="B4" labelPos="right" stroke={C.fore} fill={C.foreFill} />
  </svg>
);

export const ExternalBsAzimuthDiagram: React.FC = () => (
  <svg viewBox="0 0 360 162" className="w-full h-auto block rounded-xl border border-slate-200 bg-white">
    <Defs idPrefix="hd-ext" />
    {/* North arrow */}
    <line x1="168" y1="120" x2="168" y2="30" stroke="#334155" strokeWidth="2" strokeDasharray="4 4" markerEnd="url(#hd-ext-ref)" />
    <HaloText x={168} y={20} fill="#334155" size={12} weight={900}>
      北 (0°)
    </HaloText>
    {/* Direction to N1 */}
    <line x1="168" y1="120" x2="72" y2="86" stroke={C.ref} strokeWidth="2.6" strokeDasharray="6 4" markerEnd="url(#hd-ext-ref)" />
    {/* Departure to T2 */}
    <line x1="168" y1="120" x2="286" y2="82" stroke={C.route} strokeWidth="3" markerEnd="url(#hd-ext-route)" />
    {/* Arc: north -> N1 (direction angle) */}
    <path d="M 168 62 A 58 58 0 0 0 114 100" fill="none" stroke="#2563EB" strokeWidth="2.2" />
    <HaloText x={110} y={56} fill="#2563EB" size={10.5} weight={900}>
      方向角（北→N1）
    </HaloText>
    {/* Arc: N1 -> T2 (departure turn angle) */}
    <path d="M 128 106 A 42 42 0 0 1 208 107" fill="none" stroke={C.angle} strokeWidth="2.5" markerEnd="url(#hd-ext-angle)" />
    <HaloText x={242} y={56} fill={C.angle} size={10.5} weight={900}>
      出発角（N1→T2）
    </HaloText>
    <KnownNode cx={168} cy={120} label="T1" role="始点" labelPos="bottom" stroke={C.start} fill={C.startFill} />
    <ExtBsNode cx={60} cy={82} label="N1" role="後視" labelPos="bottom" />
    <TravNode cx={298} cy={78} label="T2" labelPos="right" />
  </svg>
);

export const SlopeHorizDiagram: React.FC = () => (
  <svg viewBox="0 0 360 150" className="w-full h-auto block rounded-xl border border-slate-200 bg-white">
    <line x1="56" y1="114" x2="296" y2="114" stroke={C.route} strokeWidth="3.2" />
    <line x1="296" y1="114" x2="296" y2="40" stroke={C.ref} strokeWidth="2.2" strokeDasharray="5 4" />
    <line x1="56" y1="114" x2="296" y2="40" stroke={C.end} strokeWidth="2.2" strokeDasharray="6 4" />
    <rect x="284" y="102" width="12" height="12" fill="none" stroke={C.ref} strokeWidth="1.6" />
    <HaloText x={176} y={136} fill={C.route} size={12.5} weight={900}>
      水平距離（これを入力）
    </HaloText>
    <HaloText x={152} y={64} fill={C.end} size={11.5} weight={800}>
      斜距離（入力しない）
    </HaloText>
    <HaloText x={304} y={80} anchor="start" fill={C.muted} size={11} weight={800}>
      高低差
    </HaloText>
    <circle cx="56" cy="114" r="5.5" fill={C.startFill} stroke={C.start} strokeWidth="2.2" />
    <circle cx="296" cy="40" r="5.5" fill={C.travFill} stroke={C.trav} strokeWidth="2.2" />
  </svg>
);

export const OpenVsRadialDiagram: React.FC = () => (
  <svg viewBox="0 0 360 150" className="w-full h-auto block rounded-xl border border-slate-200 bg-white">
    <Defs idPrefix="hd-ovr" />
    <text x="86" y="20" textAnchor="middle" fontSize="11.5" fontWeight="900" fill={C.route}>
      開放（器械点を移動）
    </text>
    <line x1="36" y1="114" x2="66" y2="62" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-ovr-route)" />
    <line x1="72" y1="54" x2="118" y2="88" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-ovr-route)" />
    <line x1="126" y1="90" x2="154" y2="52" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-ovr-route)" />
    <KnownNode cx={32} cy={120} label="T1" labelPos="bottom" stroke={C.start} fill={C.startFill} />
    <TravNode cx={70} cy={52} label="T2" labelPos="top" />
    <TravNode cx={124} cy={96} label="T3" labelPos="bottom" />
    <TravNode cx={158} cy={46} label="T4" labelPos="top" />

    <line x1="184" y1="18" x2="184" y2="136" stroke="#E2E8F0" strokeWidth="1.5" />

    <text x="272" y="20" textAnchor="middle" fontSize="11.5" fontWeight="900" fill={C.route}>
      放射（T1に固定）
    </text>
    <line x1="234" y1="116" x2="234" y2="54" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-ovr-route)" />
    <line x1="242" y1="110" x2="316" y2="64" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-ovr-route)" />
    <line x1="244" y1="116" x2="316" y2="116" stroke={C.route} strokeWidth="2.6" markerEnd="url(#hd-ovr-route)" />
    <KnownNode cx={234} cy={120} label="T1" labelPos="bottom" stroke={C.start} fill={C.startFill} />
    <TravNode cx={234} cy={44} label="T2" labelPos="right" />
    <TravNode cx={326} cy={58} label="T3" labelPos="right" />
    <TravNode cx={326} cy={116} label="T4" labelPos="right" />
  </svg>
);
