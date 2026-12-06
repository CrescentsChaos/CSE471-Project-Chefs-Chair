import { useEffect, useState } from 'react';

// Shows the logo with its empty margins cropped (transparent or white), so a logo exported on a big
// square canvas is not displayed tiny. If the picture cannot be read, it is shown as it is.
export default function BrandLogo({ src, alt, className }) {
  const [trimmed, setTrimmed] = useState(null); // { forSrc, url }

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, w, h);

        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const blank = data[i + 3] < 20 || (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240);
            if (!blank) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < 0) return;
        const cw = maxX - minX + 1;
        const ch = maxY - minY + 1;
        if (cw * ch > w * h * 0.9) return; // nothing worth cropping

        const out = document.createElement('canvas');
        out.width = cw;
        out.height = ch;
        out.getContext('2d').drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);
        if (!cancelled) setTrimmed({ forSrc: src, url: out.toDataURL('image/png') });
      } catch {
        /* unreadable picture: keep showing the original */
      }
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  return <img src={trimmed && trimmed.forSrc === src ? trimmed.url : src} alt={alt} className={className} />;
}
