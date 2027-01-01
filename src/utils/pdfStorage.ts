import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let workerConfigured = false;

export function ensurePdfWorkerConfigured() {
  if (workerConfigured) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  workerConfigured = true;
}

const PDF_IDB_NAME = 's5_fieldsurvey_pdfs_v1';
const PDF_IDB_STORE = 'pdfs';

function openPdfDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(PDF_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PDF_IDB_STORE)) {
        db.createObjectStore(PDF_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open PDF store'));
  });
}

export async function savePdfBlobToIdb(docId: string, blob: Blob): Promise<void> {
  const db = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
    tx.objectStore(PDF_IDB_STORE).put(blob, docId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save PDF'));
    };
  });
}

export async function loadPdfBlobFromIdb(docId: string): Promise<Blob | null> {
  try {
    const db = await openPdfDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readonly');
      const req = tx.objectStore(PDF_IDB_STORE).get(docId);
      req.onsuccess = () => {
        db.close();
        const val = req.result;
        resolve(val instanceof Blob ? val : null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to load PDF'));
      };
    });
  } catch {
    return null;
  }
}

export async function deletePdfBlobFromIdb(docId: string): Promise<void> {
  try {
    const db = await openPdfDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      tx.objectStore(PDF_IDB_STORE).delete(docId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to delete PDF'));
      };
    });
  } catch {
    // ignore cleanup failures
  }
}

export async function inspectPdfPageCount(blob: Blob): Promise<number | undefined> {
  try {
    ensurePdfWorkerConfigured();
    const data = new Uint8Array(await blob.arrayBuffer());
    const task = pdfjsLib.getDocument({data});
    const pdf = await task.promise;
    const count = pdf.numPages;
    await task.destroy();
    return count;
  } catch {
    return undefined;
  }
}

export function formatPdfSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
