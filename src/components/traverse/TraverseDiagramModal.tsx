import React from 'react';
import {X} from 'lucide-react';
import {
  ClosingAngleDiagram,
  ExternalBsAzimuthDiagram,
  OpenVsRadialDiagram,
  SlopeHorizDiagram,
  TurnAngleDiagram,
} from './TraverseDiagrams';

export interface TraverseDiagramModalProps {
  open: boolean;
  onClose: () => void;
}

const HELPER_DIAGRAMS: Array<{
  key: string;
  title: string;
  desc: string;
  render: () => React.ReactNode;
}> = [
  {
    key: 'turn',
    title: '観測角の向き（後視 → 次点へ右回り）',
    desc: '北からの方向角ではなく、後視方向から次点への右回りの角を入力します。',
    render: () => <TurnAngleDiagram />,
  },
  {
    key: 'close',
    title: '閉合角・結合の終端角',
    desc: '閉合（基本例）はT1でT4→T2を第1辺へ1回だけ入力。結合はB3でT3→B4を右回りで入力します。',
    render: () => <ClosingAngleDiagram />,
  },
  {
    key: 'ext',
    title: '外部後視の方向角と出発角',
    desc: '方向角（北→N1）と出発角（N1→T2）は別の角です。T4→T2の閉合角も別に指定します。',
    render: () => <ExternalBsAzimuthDiagram />,
  },
  {
    key: 'slope',
    title: '斜距離・水平距離・平面距離',
    desc: '各辺の距離欄に入れるのは水平距離（m）です。斜距離をそのまま入れないでください。',
    render: () => <SlopeHorizDiagram />,
  },
  {
    key: 'ovr',
    title: '開放と放射の違い',
    desc: '開放は器械点を次の点へ移して進みます。放射は全行とも器械点T1・後視N1を共通にします。',
    render: () => <OpenVsRadialDiagram />,
  },
];

export const TraverseDiagramModal: React.FC<TraverseDiagramModalProps> = ({open, onClose}) => {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="トラバース計算の図解"
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[88dvh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden shadow-2xl pb-safe"
      >
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <h3 className="text-sm font-extrabold text-slate-900">入力の図解（角度・距離・閉合角）</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {HELPER_DIAGRAMS.map((item) => (
            <div key={item.key} className="space-y-1.5">
              <div className="text-xs font-extrabold text-slate-900">{item.title}</div>
              {item.render()}
              <p className="text-[11px] text-slate-600 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
