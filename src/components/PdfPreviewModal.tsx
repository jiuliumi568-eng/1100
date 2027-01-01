import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Maximize2,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {JobDocument} from '../types/survey';
import {
  ensurePdfWorkerConfigured,
  formatPdfSize,
  loadPdfBlobFromIdb,
} from '../utils/pdfStorage';

interface PdfPreviewModalProps {
  document: JobDocument;
  onClose: () => void;
  onDelete?: (docId: string) => void;
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  document: doc,
  onClose,
  onDelete,
}) => {
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(doc.pageCount ?? 0);
  const [pageNum, setPageNum] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [blobCache, setBlobCache] = useState<Blob | null>(null);

  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPageNum(1);
    setZoom(1);
    setBlobCache(null);

    (async () => {
      try {
        ensurePdfWorkerConfigured();
        const blob = await loadPdfBlobFromIdb(doc.id);
        if (cancelled) return;
        if (!blob) {
          setError('PDF本体データが見つかりません。もう一度取り込んでください。');
          setLoading(false);
          return;
        }
        setBlobCache(blob);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (cancelled) return;
        const loadingTask = pdfjsLib.getDocument({data: bytes});
        loadingTaskRef.current = loadingTask;
        const pdf = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        pdfDocRef.current = pdf;
        setNumPages(pdf.numPages);
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError('PDFの読み込みに失敗しました。破損しているか非対応の形式です。');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore cancel error
      }
      pdfDocRef.current = null;
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
    };
  }, [doc.id]);

  useEffect(() => {
    if (loading || error || !pdfDocRef.current || !canvasRef.current) return;
    let cancelled = false;

    const renderPage = async () => {
      const pdf = pdfDocRef.current;
      const canvas = canvasRef.current;
      const container = scrollContainerRef.current;
      if (!pdf || !canvas) return;

      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }

      setRendering(true);
      try {
        const page = await pdf.getPage(pageNum);
        if (cancelled) return;
        const baseViewport = page.getViewport({scale: 1});
        const availWidth = Math.max(240, (container?.clientWidth ?? 360) - 24);
        const fitScale = availWidth / baseViewport.width;
        const targetScale = Math.max(0.25, Math.min(4, fitScale * zoom));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const viewport = page.getViewport({scale: targetScale});

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, viewport.width, viewport.height);

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (
          !cancelled &&
          !(err instanceof Error && err.name === 'RenderingCancelledException')
        ) {
          setError('ページの描画に失敗しました。');
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [loading, error, pageNum, zoom, numPages]);

  const handleDownload = () => {
    if (!blobCache) return;
    const url = URL.createObjectURL(blobCache);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = doc.name.toLowerCase().endsWith('.pdf') ? doc.name : `${doc.name}.pdf`;
    window.document.body.appendChild(a);
    a.click();
    window.document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-slate-950/90 text-white flex flex-col w-full h-[100dvh] pt-safe pb-safe">
      {/* Header */}
      <div className="bg-slate-900 border-b border-slate-700 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-[#FACC15] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold truncate">{doc.name}</div>
            <div className="text-[10.5px] font-mono text-slate-300">
              {numPages > 0 ? `${pageNum} / ${numPages} ページ · ` : ''}
              {formatPdfSize(doc.sizeBytes)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {blobCache && (
            <button
              type="button"
              onClick={handleDownload}
              aria-label="PDFを保存"
              className="min-h-[34px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-xs flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">保存</span>
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(doc.id)}
              aria-label="PDFを削除"
              className="min-h-[34px] min-w-[34px] rounded-lg bg-red-600/80 hover:bg-red-600 text-white flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-h-[34px] min-w-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Canvas Preview Body */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-auto scroll-touch bg-slate-800/90 flex items-start justify-center p-3"
      >
        {loading ? (
          <div className="m-auto flex flex-col items-center gap-2 text-slate-300 text-xs font-bold">
            <Loader2 className="w-7 h-7 animate-spin text-[#FACC15]" />
            <span>PDFを読み込み中...</span>
          </div>
        ) : error ? (
          <div className="m-auto max-w-sm rounded-xl bg-slate-900 border border-red-500/60 p-4 text-center space-y-2 text-xs">
            <div className="font-extrabold text-red-300">{error}</div>
            {blobCache && (
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] text-slate-950 font-extrabold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ダウンロードして開く</span>
              </button>
            )}
          </div>
        ) : (
          <div className="relative bg-white shadow-2xl rounded-sm overflow-hidden">
            <canvas ref={canvasRef} className="block" />
            {rendering && (
              <div className="absolute top-2 right-2 px-2 py-1 rounded bg-slate-900/75 text-white text-[10px] font-bold flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>描画中</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Controls */}
      {!loading && !error && numPages > 0 && (
        <div className="bg-slate-900 border-t border-slate-700 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageNum <= 1}
              onClick={() => setPageNum((p) => Math.max(1, p - 1))}
              className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold flex items-center gap-0.5"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>前</span>
            </button>
            <span className="px-2 font-mono font-bold text-slate-100 tabular-nums">
              {pageNum} / {numPages}
            </span>
            <button
              type="button"
              disabled={pageNum >= numPages}
              onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
              className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold flex items-center gap-0.5"
            >
              <span>次</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              aria-label="縮小"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-h-[36px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-mono font-bold flex items-center gap-1"
            >
              <Maximize2 className="w-3 h-3" />
              <span>{Math.round(zoom * 100)}%</span>
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              aria-label="拡大"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>,
    window.document.body
  );
};
