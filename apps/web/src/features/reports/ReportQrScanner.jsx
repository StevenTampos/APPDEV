import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImageUp } from 'lucide-react';
import QrScanner from 'qr-scanner';

const acknowledgementReference = /^RPT-[A-Za-z0-9_-]{32}$/;

export function ReportQrScanner({ onReference, lookupBusy = false, lookupError = '' }) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const busyRef = useRef(false);

  const processReference = useCallback(async (value) => {
    setCameraOpen(false);
    if (!acknowledgementReference.test(value)) {
      setError('This QR code does not contain a valid acknowledgement reference.');
      return;
    }
    setError('');
    await onReference(value);
  }, [onReference]);

  const handleCameraResult = useCallback(async (result) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await processReference(result.data);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [processReference]);

  useEffect(() => {
    if (!cameraOpen || !videoRef.current) return undefined;
    const scanner = new QrScanner(videoRef.current, handleCameraResult, {
      preferredCamera: 'environment',
      returnDetailedScanResult: true,
    });
    scannerRef.current = scanner;
    let active = true;
    scanner.start().catch(() => {
      if (!active) return;
      setError('Camera access failed. Allow camera access or upload a QR image instead.');
      setCameraOpen(false);
    });
    return () => {
      active = false;
      scanner.stop();
      scanner.destroy();
      if (scannerRef.current === scanner) scannerRef.current = null;
    };
  }, [cameraOpen, handleCameraResult]);

  const scanImage = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
      await processReference(result.data);
    } catch {
      setError('Could not read a QR code from that image. Try another image or use the camera.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return <section className="qr-scanner-panel" aria-labelledby="qr-scanner-heading">
    <div className="qr-scanner-heading"><div><h2 id="qr-scanner-heading">Find a report by QR</h2><p>Scan the acknowledgement QR. Only authorized staff can access reports.</p></div></div>
    <div className="qr-scanner-controls">
      <input id="acknowledgement-qr-image" type="file" accept="image/*" onChange={scanImage} disabled={busy || lookupBusy} />
      <label aria-disabled={busy || lookupBusy} className={`button button-secondary ${busy || lookupBusy ? 'button-disabled' : ''}`} htmlFor="acknowledgement-qr-image">
        <ImageUp size={15} /> Upload acknowledgement QR image
      </label>
      <button className="button button-secondary" type="button" disabled={busy || lookupBusy} onClick={() => { setError(''); setCameraOpen((open) => !open); }}>
        <Camera size={15} /> {cameraOpen ? 'Stop camera scanner' : 'Start camera scanner'}
      </button>
    </div>
    {cameraOpen && <video ref={videoRef} className="qr-camera-preview" aria-label="Acknowledgement QR camera preview" autoPlay muted playsInline />}
    {(busy || lookupBusy) && <p className="field-hint" role="status">Reading QR and searching this barangay’s reports…</p>}
    {error && <div className="notice notice-error qr-scanner-error" role="alert">{error}</div>}
    {lookupError && <div className="notice notice-error qr-scanner-error" role="alert">{lookupError}</div>}
  </section>;
}
