import { useEffect, useRef, useState } from 'react';
import { CURRENCY } from '../constants';
import { verifyQr } from '../api/reservationApi';

// Staff screen: scan (camera) or type/paste the text of a customer's QR code.
// USB / Bluetooth barcode scanners work too: they type the code and press Enter.
export default function ScanPage() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null); // { ok, message, summary, kind }
  const [busy, setBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef(null);
  const inputRef = useRef(null);
  const busyRef = useRef(false);
  const cameraSupported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  const verify = async (text) => {
    const value = text.trim();
    if (!value || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setResult(null);
    try {
      const data = await verifyQr(value);
      setResult({ ok: true, ...data });
    } catch (err) {
      setResult({ ok: false, message: err.message });
    } finally {
      busyRef.current = false;
      setBusy(false);
      setCode('');
      if (inputRef.current) inputRef.current.focus();
    }
  };

  // Camera scanning with the browser's BarcodeDetector (Chrome / Edge / Android). Others: use the text box.
  useEffect(() => {
    if (!cameraOn) return undefined;
    let stream;
    let timer;
    let stopped = false;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        timer = setInterval(async () => {
          if (busyRef.current || !videoRef.current) return;
          try {
            const found = await detector.detect(videoRef.current);
            if (found.length > 0) {
              setCameraOn(false);
              verify(found[0].rawValue);
            }
          } catch {
            /* a frame that cannot be read: try the next one */
          }
        }, 400);
      } catch (err) {
        setCameraError(`Could not open the camera: ${err.message}`);
        setCameraOn(false);
      }
    })();

    return () => {
      stopped = true;
      clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOn]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 text-stone-900">
      <h1 className="font-display text-3xl">Scan QR</h1>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          verify(code);
        }}
        className="space-y-3 rounded-xl border border-stone-200 bg-white p-5"
      >
        <label htmlFor="qr-code" className="block text-sm font-medium text-stone-700">
          Code
        </label>
        <input
          id="qr-code"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="CT1|RSV-XXXXXXXX|…"
          className="input font-mono"
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !code.trim()} className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50">
            {busy ? 'Checking…' : 'Verify'}
          </button>
          {cameraSupported ? (
            <button type="button" onClick={() => { setCameraError(''); setCameraOn((on) => !on); }} className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100">
              {cameraOn ? 'Stop camera' : 'Scan with camera'}
            </button>
          ) : (
            <span className="self-center text-xs text-stone-500">No camera scanning in this browser.</span>
          )}
        </div>
        {cameraError && <p role="alert" className="text-sm text-red-700">{cameraError}</p>}
        {cameraOn && <video ref={videoRef} muted playsInline className="w-full rounded-lg bg-black" />}
      </form>

      {result && (
        <div role={result.ok ? 'status' : 'alert'} className={`rounded-xl border p-5 ${result.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-red-300 bg-red-50 text-red-900'}`}>
          <h2 className="font-display text-xl">{result.ok ? `✓ ${result.message}` : `✕ ${result.message}`}</h2>
          {result.ok && result.summary && (
            <dl className="mt-3 space-y-1 text-sm">
              <div><dt className="inline font-semibold">Code: </dt><dd className="inline">{result.reference}</dd></div>
              <div><dt className="inline font-semibold">Guest: </dt><dd className="inline">{result.summary.guest}</dd></div>
              {result.kind === 'reservation' ? (
                <>
                  <div><dt className="inline font-semibold">When: </dt><dd className="inline">{result.summary.date}, {result.summary.time}</dd></div>
                  <div><dt className="inline font-semibold">Table: </dt><dd className="inline">{result.summary.table} · party of {result.summary.partySize}</dd></div>
                </>
              ) : (
                <>
                  <div><dt className="inline font-semibold">Restaurant: </dt><dd className="inline">{result.summary.restaurant}</dd></div>
                  <div>
                    <dt className="inline font-semibold">Handover: </dt>
                    <dd className="inline">{result.summary.fulfillment === 'delivery' ? `Deliver to table ${result.summary.table || '?'}` : 'Pickup'}</dd>
                  </div>
                  <div><dt className="inline font-semibold">Items: </dt><dd className="inline">{result.summary.items.join(', ')} ({CURRENCY}{result.summary.total})</dd></div>
                </>
              )}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
