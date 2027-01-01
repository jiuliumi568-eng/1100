import React, {useEffect, useRef, useState} from 'react';
import {Mic, Play, Square, Trash2, X} from 'lucide-react';

const MAX_RECORD_SEC = 30;
const TARGET_AUDIO_BPS = 20000;

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported check errors
    }
  }
  return '';
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

interface VoiceMemoInputProps {
  value: string;
  onChange: (next: string) => void;
  voiceMemoDataUrl?: string;
  voiceMemoDurationSec?: number;
  onChangeVoiceMemo?: (dataUrl: string | undefined, durationSec: number | undefined) => void;
  placeholder?: string;
  label?: string;
}

export const VoiceMemoInput: React.FC<VoiceMemoInputProps> = ({
  value,
  onChange,
  voiceMemoDataUrl,
  voiceMemoDurationSec,
  onChangeVoiceMemo,
  placeholder = 'メモを入力',
  label = 'メモ / ボイスメモ',
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSec, setPlaySec] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onChangeVoiceMemoRef = useRef(onChangeVoiceMemo);
  onChangeVoiceMemoRef.current = onChangeVoiceMemo;

  const stopStreamTracks = () => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
  };

  const clearRecordTimer = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const stopPlayback = () => {
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    setIsPlaying(false);
    setPlaySec(0);
  };

  const stopRecording = (cancel = false) => {
    cancelledRef.current = cancel;
    clearRecordTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopStreamTracks();
      }
    } else {
      stopStreamTracks();
    }
    recorderRef.current = null;
    setIsRecording(false);
  };

  useEffect(() => {
    stopPlayback();
  }, [voiceMemoDataUrl]);

  useEffect(() => {
    return () => {
      stopRecording(true);
      stopPlayback();
    };
  }, []);

  const handleToggleRecord = async () => {
    setVoiceError(null);
    if (isRecording) {
      stopRecording(false);
      return;
    }
    stopPlayback();
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('この端末はボイスメモ録音に非対応です');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      streamRef.current = stream;
      const mimeType = pickAudioMimeType();
      const opts: MediaRecorderOptions = {audioBitsPerSecond: TARGET_AUDIO_BPS};
      if (mimeType) opts.mimeType = mimeType;
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, opts);
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, {mimeType}) : new MediaRecorder(stream);
      }
      chunksRef.current = [];
      cancelledRef.current = false;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        clearRecordTimer();
        stopStreamTracks();
        const elapsedSec = Math.max(
          1,
          Math.min(MAX_RECORD_SEC, Math.round((Date.now() - recordStartedAtRef.current) / 1000))
        );
        setIsRecording(false);
        setRecordElapsedSec(0);
        if (cancelledRef.current || chunksRef.current.length === 0) {
          chunksRef.current = [];
          return;
        }
        const blobType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, {type: blobType});
        chunksRef.current = [];
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          if (result) {
            onChangeVoiceMemoRef.current?.(result, elapsedSec);
          } else {
            setVoiceError('録音データの保存に失敗しました');
          }
        };
        reader.onerror = () => {
          setVoiceError('録音データの読み込みに失敗しました');
        };
        reader.readAsDataURL(blob);
      };
      recorder.onerror = () => {
        setVoiceError('録音中にエラーが発生しました');
        stopRecording(true);
      };

      recorderRef.current = recorder;
      recordStartedAtRef.current = Date.now();
      setRecordElapsedSec(0);
      setIsRecording(true);
      recorder.start();

      recordTimerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordElapsedSec(Math.min(sec, MAX_RECORD_SEC));
        if (sec >= MAX_RECORD_SEC) {
          stopRecording(false);
        }
      }, 250);
    } catch (err) {
      stopStreamTracks();
      setIsRecording(false);
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setVoiceError('マイクの使用許可が必要です（端末設定からマイクを許可してください）');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError('マイクが見つかりませんでした');
      } else {
        setVoiceError('ボイスメモの録音を開始できませんでした');
      }
    }
  };

  const handleTogglePlay = () => {
    setVoiceError(null);
    if (!voiceMemoDataUrl) return;
    if (isPlaying) {
      stopPlayback();
      return;
    }
    try {
      const audio = new Audio(voiceMemoDataUrl);
      audioRef.current = audio;
      audio.ontimeupdate = () => {
        setPlaySec(audio.currentTime || 0);
      };
      audio.onended = () => {
        audioRef.current = null;
        setIsPlaying(false);
        setPlaySec(0);
      };
      audio.onerror = () => {
        audioRef.current = null;
        setIsPlaying(false);
        setPlaySec(0);
        setVoiceError('ボイスメモを再生できませんでした');
      };
      setIsPlaying(true);
      setPlaySec(0);
      void audio.play().catch(() => {
        audioRef.current = null;
        setIsPlaying(false);
        setPlaySec(0);
        setVoiceError('ボイスメモを再生できませんでした');
      });
    } catch {
      setIsPlaying(false);
      setVoiceError('ボイスメモを再生できませんでした');
    }
  };

  const totalSec = voiceMemoDurationSec ?? 0;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[10px] font-bold text-slate-600">{label}</label>
        <div className="flex items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="テキストメモをクリア"
              className="h-6 px-1.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-500 hover:text-slate-900 flex items-center gap-0.5"
            >
              <X className="w-3 h-3" />
              <span>消去</span>
            </button>
          )}
          {onChangeVoiceMemo && (
            <button
              type="button"
              onClick={() => void handleToggleRecord()}
              className={`h-7 px-2 rounded-lg border text-[10.5px] font-extrabold flex items-center gap-1 transition-colors ${
                isRecording
                  ? 'bg-red-600 border-red-700 text-white animate-pulse'
                  : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="w-3 h-3 fill-current shrink-0" />
                  <span>停止 {formatSec(recordElapsedSec)}</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                  <span>{voiceMemoDataUrl ? '録り直す' : '録音'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {isRecording && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] font-bold text-red-700">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
            <span>
              録音中 {formatSec(recordElapsedSec)} / {formatSec(MAX_RECORD_SEC)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => stopRecording(true)}
            className="text-[10px] font-bold text-red-700 underline shrink-0"
          >
            キャンセル
          </button>
        </div>
      )}

      {!isRecording && voiceMemoDataUrl && (
        <div className="rounded-lg border border-sky-300 bg-sky-50 px-2 py-1.5 flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePlay}
            className={`h-7 px-2.5 rounded-md border text-[10.5px] font-extrabold flex items-center gap-1 shrink-0 ${
              isPlaying
                ? 'bg-sky-700 border-sky-800 text-white'
                : 'bg-white border-sky-400 text-sky-900 hover:bg-sky-100'
            }`}
          >
            {isPlaying ? (
              <>
                <Square className="w-3 h-3 fill-current shrink-0" />
                <span>停止</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current shrink-0" />
                <span>再生</span>
              </>
            )}
          </button>
          <div className="flex-1 min-w-0 text-[10.5px] font-mono font-bold text-sky-950 truncate">
            ボイスメモ {isPlaying ? `${formatSec(playSec)} / ` : ''}
            {totalSec > 0 ? formatSec(totalSec) : '録音済'}
          </div>
          {onChangeVoiceMemo && (
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                onChangeVoiceMemo(undefined, undefined);
              }}
              aria-label="ボイスメモを削除"
              className="h-7 w-7 rounded-md border border-slate-300 bg-white hover:bg-red-50 hover:border-red-300 text-slate-600 hover:text-red-700 flex items-center justify-center shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-[#CA8A04] bg-white text-xs font-medium text-slate-900 resize-none leading-snug"
      />
      {voiceError && (
        <div className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          {voiceError}
        </div>
      )}
    </div>
  );
};
