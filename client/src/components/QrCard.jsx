// Shows a booking's QR code (from the QR API) with its reference. Staff scan it once at check-in / handover.
export default function QrCard({ qr, title = 'QR code' }) {
  if (!qr) return null;
  return (
    <div className="flex items-center gap-4 rounded-lg border border-stone-200 bg-stone-50 p-3">
      {qr.image ? (
        <img src={qr.image} alt={`QR code ${qr.reference}`} className="h-28 w-28 flex-none rounded bg-white p-1" />
      ) : (
        <div className="flex h-28 w-28 flex-none items-center justify-center rounded border border-dashed border-stone-300 bg-white p-2 text-center text-xs text-stone-500">
          Image unavailable. Give staff the code.
        </div>
      )}
      <div className="min-w-0 text-sm">
        <p className="font-medium text-stone-800">{title}</p>
        <p className="mt-1 font-mono text-base font-semibold tracking-wider text-pine">{qr.reference}</p>
      </div>
    </div>
  );
}
