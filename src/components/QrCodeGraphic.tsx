import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeGraphicProps {
  value: string;
  size?: number;
  label: string;
}

export function QrCodeGraphic({ value, size = 160, label }: QrCodeGraphicProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: { dark: '#0b172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError('');
        }
      })
      .catch(() => {
        if (active) setError('QR generation failed');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-500 text-center p-2"
      >
        {error}
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="bg-slate-100 border border-slate-200 rounded-xl animate-pulse"
        aria-label={`Generating QR code for ${label}`}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR code for ${label}`}
      width={size}
      height={size}
      className="rounded-xl border border-slate-200 bg-white p-2 shadow-xs"
    />
  );
}
