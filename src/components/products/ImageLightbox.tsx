import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Download, X, ZoomIn, ZoomOut } from 'lucide-react';
import { MAX_SCALE, MIN_SCALE, RESET_VIEW, zoomAt, type View } from './image-zoom';

export interface LightboxImage {
  src: string;
  alt?: string | null;
  downloadHref?: string;
}

export function imageDownloadHref(productId?: string, imageId?: string): string | undefined {
  return productId && imageId ? `/api/products/${productId}/images/${imageId}/download` : undefined;
}

const TOOL_CLASS =
  'h-9 min-w-9 px-2 inline-flex items-center justify-center gap-1.5 rounded-md bg-white/10 text-white text-[13px] no-underline hover:bg-white/20 disabled:opacity-40';

const Viewer: React.FC<{ image: LightboxImage }> = ({ image }) => {
  const [view, setView] = React.useState<View>(RESET_VIEW);
  const [dragging, setDragging] = React.useState(false);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const dragDistance = React.useRef(0);

  const pointFromCenter = (clientX: number, clientY: number) => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
  };

  // React registers wheel listeners as passive, which would let pinch gestures zoom the whole page.
  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const point = pointFromCenter(e.clientX, e.clientY);
      const factor = Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.003));
      setView((v) => zoomAt(v, v.scale * factor, point));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  const step = (factor: number) => setView((v) => zoomAt(v, v.scale * factor, { x: 0, y: 0 }));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragDistance.current = 0;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const { movementX, movementY } = e;
    dragDistance.current += Math.abs(movementX) + Math.abs(movementY);
    setView((v) => (v.scale > MIN_SCALE ? { ...v, x: v.x + movementX, y: v.y + movementY } : v));
  };

  const onClick = (e: React.MouseEvent) => {
    if (dragDistance.current > 4) return;
    const point = pointFromCenter(e.clientX, e.clientY);
    setView((v) => (v.scale > MIN_SCALE ? RESET_VIEW : zoomAt(v, 2.5, point)));
  };

  const cursor = dragging && view.scale > MIN_SCALE ? 'cursor-grabbing' : view.scale > MIN_SCALE ? 'cursor-grab' : 'cursor-zoom-in';

  return (
    <>
      <div className="flex items-center justify-end gap-2 p-3">
        <button type="button" className={TOOL_CLASS} onClick={() => step(1 / 1.5)} disabled={view.scale <= MIN_SCALE} aria-label="Zoom out">
          <ZoomOut className="h-4 w-4" />
        </button>
        <button type="button" className={`${TOOL_CLASS} w-16`} onClick={() => setView(RESET_VIEW)} aria-label="Reset zoom">
          {Math.round(view.scale * 100)}%
        </button>
        <button type="button" className={TOOL_CLASS} onClick={() => step(1.5)} disabled={view.scale >= MAX_SCALE} aria-label="Zoom in">
          <ZoomIn className="h-4 w-4" />
        </button>
        <a className={TOOL_CLASS} href={image.downloadHref ?? image.src} target="_blank" rel="noreferrer">
          <Download className="h-4 w-4" /> Save
        </a>
        <DialogPrimitive.Close className={TOOL_CLASS} aria-label="Close">
          <X className="h-4 w-4" />
        </DialogPrimitive.Close>
      </div>
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onClick={onClick}
        className={`flex-1 min-h-0 flex items-center justify-center overflow-hidden touch-none select-none ${cursor}`}
      >
        <img
          src={image.src}
          alt={image.alt ?? ''}
          draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          className="max-w-full max-h-full object-contain"
        />
      </div>
    </>
  );
};

const ImageLightbox: React.FC<{
  image: LightboxImage;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ image, open, onOpenChange }) => (
  <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black/85" />
      <DialogPrimitive.Content aria-describedby={undefined} className="pointer-events-auto fixed inset-0 z-[60] flex flex-col outline-none">
        <DialogPrimitive.Title className="sr-only">Image preview</DialogPrimitive.Title>
        <Viewer key={image.src} image={image} />
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
);

export const ZoomableImage: React.FC<LightboxImage & { className?: string }> = ({ className, ...image }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="View image"
        className={`block shrink-0 overflow-hidden rounded-md border border-ds-line cursor-zoom-in ${className ?? ''}`}
      >
        <img src={image.src} alt={image.alt ?? ''} className="w-full h-full object-cover" />
      </button>
      <ImageLightbox image={image} open={open} onOpenChange={setOpen} />
    </>
  );
};

export default ImageLightbox;
