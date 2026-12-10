import { useRef, useEffect, useCallback } from 'react';
import type { Point, ImageTransform, ThemeMode } from '../types';

interface ImageCanvasProps {
  image: HTMLImageElement | null;
  transform: ImageTransform;
  zoom: number;
  onZoomChange: (z: number) => void;
  contourPoints: Point[];
  referencePoints: Point[];
  referenceActive: boolean;
  manualMode: boolean;
  onContourAdd: (p: Point) => void;
  onContourMove: (index: number, p: Point) => void;
  onContourRemove: (index: number) => void;
  onReferenceAdd: (p: Point) => void;
  onMeasureRefComplete?: () => void;
  theme: ThemeMode;
  fitTrigger: number;
  onFitRequest: () => void;
}

const HANDLE_RADIUS = 8;

export default function ImageCanvas({
  image,
  transform,
  zoom,
  onZoomChange,
  contourPoints,
  referencePoints,
  referenceActive,
  manualMode,
  onContourAdd,
  onContourMove,
  onContourRemove,
  onReferenceAdd,
  theme,
  fitTrigger,
  onFitRequest,
}: ImageCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragStateRef = useRef<{
    type: 'none' | 'contour' | 'pan';
    index: number;
    startX: number;
    startY: number;
  }>({ type: 'none', index: -1, startX: 0, startY: 0 });
  const scrollRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });

  const getColors = () => {
    if (theme === 'dark') {
      return {
        bg: '#1e1e1e',
        draw: '#FF5555',
        ref: '#5555FF',
        fill: 'rgba(255, 85, 85, 0.25)',
        outline: 'rgba(255, 85, 85, 0.75)',
        handleStroke: '#ffffff',
      };
    }
    return {
      bg: '#ffffff',
      draw: '#FF0000',
      ref: '#0000FF',
      fill: 'rgba(255, 0, 0, 0.25)',
      outline: 'rgba(255, 0, 0, 0.75)',
      handleStroke: '#ffffff',
    };
  };

  // Compute display size and rotated dimensions
  const getDisplaySize = useCallback(() => {
    if (!image) return { w: 0, h: 0 };
    const rot = transform.rotation % 360;
    const iw = image.naturalWidth;
    const ih = image.naturalHeight;
    if (rot === 90 || rot === 270) {
      return { w: Math.round(ih * zoom), h: Math.round(iw * zoom) };
    }
    return { w: Math.round(iw * zoom), h: Math.round(ih * zoom) };
  }, [image, zoom, transform.rotation]);

  const getOriginalSize = useCallback(() => {
    if (!image) return { w: 0, h: 0 };
    return { w: image.naturalWidth, h: image.naturalHeight };
  }, [image]);

  // Forward: T(disp) = translate(w/2,h/2) * R(θ) * Flip * translate(-dw/2,-dh/2) * scale(z)
  // where: w,h = display (canvas) dims (swap w/h if rotated 90/270),
  //        dw,dh = drawn source image dims at zoom z: dw = iw*z, dh = ih*z (always)
  const displayToOriginal = useCallback(
    (dx: number, dy: number): Point => {
      if (!image) return { x: 0, y: 0 };
      const rot = ((transform.rotation % 360) + 360) % 360;
      const orig = getOriginalSize();
      const isRotated = rot === 90 || rot === 270;
      const dispW = (isRotated ? orig.h : orig.w) * zoom;
      const dispH = (isRotated ? orig.w : orig.h) * zoom;
      const dw = orig.w * zoom;
      const dh = orig.h * zoom;

      // Reverse: translate(-w/2, -h/2) → R(-θ) → Flip → translate(dw/2, dh/2) → /z
      const cx = dx - dispW / 2;
      const cy = dy - dispH / 2;
      const theta = (-rot * Math.PI) / 180;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const rx = cos * cx - sin * cy;
      const ry = sin * cx + cos * cy;
      const sx = transform.flipH ? -rx : rx;
      const sy = transform.flipV ? -ry : ry;
      const ox = (sx + dw / 2) / zoom;
      const oy = (sy + dh / 2) / zoom;
      return { x: ox, y: oy };
    },
    [image, transform, zoom, getOriginalSize]
  );

  const originalToDisplay = useCallback(
    (p: Point): Point => {
      if (!image) return { x: 0, y: 0 };
      const rot = ((transform.rotation % 360) + 360) % 360;
      const orig = getOriginalSize();
      const isRotated = rot === 90 || rot === 270;
      const dispW = (isRotated ? orig.h : orig.w) * zoom;
      const dispH = (isRotated ? orig.w : orig.h) * zoom;
      const dw = orig.w * zoom;
      const dh = orig.h * zoom;

      const sx = p.x * zoom - dw / 2;
      const sy = p.y * zoom - dh / 2;
      const fx = transform.flipH ? -sx : sx;
      const fy = transform.flipV ? -sy : sy;
      const theta = (rot * Math.PI) / 180;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const rx = cos * fx - sin * fy;
      const ry = sin * fx + cos * fy;
      const dx = rx + dispW / 2;
      const dy = ry + dispH / 2;
      return { x: dx, y: dy };
    },
    [image, transform, zoom, getOriginalSize]
  );

  // Draw everything
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const colors = getColors();

    const { w, h } = getDisplaySize();
    canvas.width = Math.max(w, 1);
    canvas.height = Math.max(h, 1);

    if (!image || w < 1 || h < 1) {
      return;
    }

    // Draw image with transforms
    ctx.save();
    ctx.filter = `brightness(${transform.brightness}) contrast(${transform.contrast})`;

    // Apply rotation around center then translate appropriately
    const rot = ((transform.rotation % 360) + 360) % 360;
    ctx.translate(w / 2, h / 2);
    ctx.rotate((rot * Math.PI) / 180);
    if (transform.flipH) ctx.scale(-1, 1);
    if (transform.flipV) ctx.scale(1, -1);

    // Draw image centered
    const drawW = rot === 90 || rot === 270 ? h : w;
    const drawH = rot === 90 || rot === 270 ? w : h;
    ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Draw reference points
    const refDisplay = referencePoints.map(originalToDisplay);
    if (refDisplay.length >= 1) {
      for (const p of refDisplay) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, HANDLE_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = colors.ref;
        ctx.fill();
        ctx.strokeStyle = colors.handleStroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (refDisplay.length === 2) {
        ctx.beginPath();
        ctx.setLineDash([5, 2]);
        ctx.moveTo(refDisplay[0].x, refDisplay[0].y);
        ctx.lineTo(refDisplay[1].x, refDisplay[1].y);
        ctx.strokeStyle = colors.ref;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Draw contour polygon fill
    const contourDisplay = contourPoints.map(originalToDisplay);
    if (contourDisplay.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(contourDisplay[0].x, contourDisplay[0].y);
      for (let i = 1; i < contourDisplay.length; i++) {
        ctx.lineTo(contourDisplay[i].x, contourDisplay[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = colors.fill;
      ctx.fill();
      ctx.strokeStyle = colors.outline;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Draw contour lines and points
    for (let i = 0; i < contourDisplay.length; i++) {
      const p = contourDisplay[i];
      if (i > 0) {
        const prev = contourDisplay[i - 1];
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = colors.draw;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, HANDLE_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = colors.draw;
      ctx.fill();
      ctx.strokeStyle = colors.handleStroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [
    image,
    transform,
    zoom,
    contourPoints,
    referencePoints,
    theme,
    getDisplaySize,
    originalToDisplay,
  ]);

  useEffect(() => {
    draw();
  }, [draw]);

  // Fit zoom to container
  const fitToContainer = useCallback(() => {
    const container = containerRef.current;
    if (!container || !image) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw < 2 || ch < 2) {
      requestAnimationFrame(onFitRequest);
      return;
    }
    const iw = image.naturalWidth;
    const ih = image.naturalHeight;
    const rot = ((transform.rotation % 360) + 360) % 360;
    const effW = rot === 90 || rot === 270 ? ih : iw;
    const effH = rot === 90 || rot === 270 ? iw : ih;
    if (effW === 0 || effH === 0) return;
    let s = Math.min(cw / effW, ch / effH);
    s = Math.min(1, s);
    s = Math.max(0.1, Math.min(5, s));
    onZoomChange(s);
  }, [image, transform.rotation, onZoomChange, onFitRequest]);

  useEffect(() => {
    if (fitTrigger > 0) {
      fitToContainer();
    }
  }, [fitTrigger, fitToContainer]);

  useEffect(() => {
    if (image) fitToContainer();
  }, [image, transform.rotation, fitToContainer]);

  // Resize observer
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      draw();
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [image, draw, zoom]);

  // Wheel event - need non-passive for preventDefault
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const handler = (e: WheelEvent) => {
      if (!image) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const newZoom = Math.max(0.1, Math.min(5, zoom * factor));
      onZoomChange(newZoom);
    };
    canvas.addEventListener('wheel', handler, { passive: false });
    return () => canvas.removeEventListener('wheel', handler);
  }, [image, zoom, onZoomChange]);

  // Mouse handlers
  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const findContourHandle = (disp: Point): number => {
    const contourDisp = contourPoints.map(originalToDisplay);
    for (let i = 0; i < contourDisp.length; i++) {
      const d = Math.hypot(disp.x - contourDisp[i].x, disp.y - contourDisp[i].y);
      if (d <= HANDLE_RADIUS + 4) return i;
    }
    return -1;
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!image) return;
    e.preventDefault();
    const disp = getCanvasCoords(e);
    const idx = findContourHandle(disp);
    if (idx >= 0) {
      onContourRemove(idx);
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!image) return;
    const disp = getCanvasCoords(e);

    // Middle button or shift: pan
    if (e.button === 1 || e.shiftKey) {
      dragStateRef.current = {
        type: 'pan',
        index: -1,
        startX: e.clientX,
        startY: e.clientY,
      };
      scrollRef.current = {
        left: containerRef.current!.scrollLeft,
        top: containerRef.current!.scrollTop,
      };
      return;
    }

    if (e.button !== 0) return;

    if (referenceActive) {
      const orig = displayToOriginal(disp.x, disp.y);
      onReferenceAdd(orig);
      return;
    }

    // Always allow dragging existing contour handles (both modes, for post-auto fine tuning)
    const idx = findContourHandle(disp);
    if (idx >= 0) {
      dragStateRef.current = {
        type: 'contour',
        index: idx,
        startX: disp.x,
        startY: disp.y,
      };
      return;
    }

    if (manualMode) {
      const orig = displayToOriginal(disp.x, disp.y);
      onContourAdd(orig);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const ds = dragStateRef.current;
    if (ds.type === 'pan') {
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      const c = containerRef.current!;
      c.scrollLeft = scrollRef.current.left - dx;
      c.scrollTop = scrollRef.current.top - dy;
    } else if (ds.type === 'contour') {
      const disp = getCanvasCoords(e);
      const orig = displayToOriginal(disp.x, disp.y);
      onContourMove(ds.index, orig);
    }
  };

  const handleMouseUp = () => {
    dragStateRef.current = { type: 'none', index: -1, startX: 0, startY: 0 };
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 overflow-auto rounded-lg border ${
        theme === 'dark'
          ? 'border-neutral-700 bg-[#1e1e1e]'
          : 'border-neutral-300 bg-white'
      }`}
      style={{
        backgroundImage:
          theme === 'dark'
            ? 'linear-gradient(45deg, #2a2a2a 25%, transparent 25%), linear-gradient(-45deg, #2a2a2a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2a2a 75%), linear-gradient(-45deg, transparent 75%, #2a2a2a 75%)'
            : 'linear-gradient(45deg, #f0f0f0 25%, transparent 25%), linear-gradient(-45deg, #f0f0f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f0f0f0 75%), linear-gradient(-45deg, transparent 75%, #f0f0f0 75%)',
        backgroundSize: '20px 20px',
        backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
      }}
    >
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onContextMenu={handleContextMenu}
        className="block"
        style={{
          maxWidth: 'none',
          cursor: referenceActive
            ? 'cell'
            : dragStateRef.current.type === 'pan'
            ? 'grabbing'
            : 'crosshair',
        }}
      />
    </div>
  );
}
