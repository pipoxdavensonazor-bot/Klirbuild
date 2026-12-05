import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

type Props = {
  open: boolean;
  onClose: () => void;
  onDetected: (text: string) => void;
};

type NativeBarcodeDetector = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options: { formats: string[] }) => NativeBarcodeDetector;

const ZXING_FORMATS = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128'] as const;

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach(t => t.stop());
}

export const BarcodeScannerModal = ({ open, onClose, onDetected }: Props) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let reader: { reset?: () => void; decodeFromVideoDevice?: (...a: never[]) => Promise<unknown> } | null = null;
    const video = videoRef.current;

    const fail = (msg: string) => {
      if (!cancelled) setError(msg);
    };

    const start = async () => {
      setError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        fail('La caméra n’est pas disponible sur cet appareil.');
        return;
      }
      if (!video) return;

      try {
        const hasNative = 'BarcodeDetector' in window;
        if (hasNative) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: 'environment' } },
          });
          if (cancelled) {
            stopStream(stream);
            return;
          }
          video.srcObject = stream;
          await video.play();
          setRunning(true);
          const Detector = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector;
          const native = new Detector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
          });
          const tick = async () => {
            if (cancelled || video.readyState < 2) {
              raf = requestAnimationFrame(() => { void tick(); });
              return;
            }
            try {
              const found = await native.detect(video);
              const text = found.find(f => f.rawValue)?.rawValue?.trim();
              if (text) {
                onDetected(text);
                onClose();
                return;
              }
            } catch {
              /* keep scanning */
            }
            raf = requestAnimationFrame(() => { void tick(); });
          };
          void tick();
          return;
        }

        const zxing = await import('@zxing/browser');
        const hintsLib = await import('@zxing/library');
        if (cancelled) return;
        const hints = new Map();
        const formats = ZXING_FORMATS.map(name => hintsLib.BarcodeFormat[name]);
        hints.set(hintsLib.DecodeHintType.POSSIBLE_FORMATS, formats);
        hints.set(hintsLib.DecodeHintType.TRY_HARDER, true);
        const multi = new zxing.BrowserMultiFormatReader(hints);
        reader = multi;
        const devices = await zxing.BrowserCodeReader.listVideoInputDevices();
        const back = devices.find(d => /back|arrière|environment|rear/i.test(d.label));
        const deviceId = back?.deviceId || devices[0]?.deviceId;
        setRunning(true);
        await multi.decodeFromVideoDevice(deviceId, video, (result) => {
          const text = result?.getText()?.trim();
          if (!text || cancelled) return;
          onDetected(text);
          onClose();
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Caméra indisponible';
        if (/permission|not allowed|denied/i.test(msg)) {
          fail('Autorisez l’accès à la caméra pour scanner un code-barres.');
        } else {
          fail(msg);
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      try { reader?.reset?.(); } catch { /* ignore */ }
      stopStream(stream);
      if (video) video.srcObject = null;
      setRunning(false);
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button type="button" className="absolute inset-0 bg-black/70" aria-label="Fermer" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-brand-dark text-white">
          <p className="text-sm font-semibold flex items-center gap-2">
            <Camera className="w-4 h-4 text-accent" /> Scanner un code-barres
          </p>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="bg-black aspect-[3/4] relative">
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />
          {!running && !error && (
            <p className="absolute inset-0 flex items-center justify-center text-white text-sm">Ouverture de la caméra…</p>
          )}
        </div>
        <div className="p-3 text-xs text-slate-600">
          {error ? <p className="text-red-600">{error}</p> : <p>Placez le code dans le cadre. EAN, UPC ou Code128.</p>}
        </div>
      </div>
    </div>
  );
};
