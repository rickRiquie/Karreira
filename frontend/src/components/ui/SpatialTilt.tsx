import { useRef, type MouseEvent, type ReactNode } from "react";

interface SpatialTiltProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  liftPx?: number;
}

export function SpatialTilt({
  children,
  className = "",
  maxTilt = 5,
  liftPx = 4,
}: SpatialTiltProps) {
  const innerRef = useRef<HTMLDivElement | null>(null);

  const isReducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const handleMouseEnter = () => {
    const el = innerRef.current;
    if (!el || isReducedMotion()) return;
    el.style.willChange = "transform";
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = innerRef.current;
    if (!el || isReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    const rotateX = (-py * maxTilt * 2).toFixed(2);
    const rotateY = (px * maxTilt * 2).toFixed(2);

    el.style.transition = "transform 0.08s ease-out";
    el.style.transform = `perspective(950px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translate3d(0, -${liftPx}px, 8px)`;
  };

  const handleMouseLeave = () => {
    const el = innerRef.current;
    if (!el) return;
    el.style.transition = "transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = "perspective(950px) rotateX(0deg) rotateY(0deg) translate3d(0, 0, 0)";
    window.setTimeout(() => {
      if (innerRef.current) {
        innerRef.current.style.willChange = "auto";
      }
    }, 360);
  };

  return (
    <div
      className={`spatial-tilt-wrap ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div
        ref={innerRef}
        className="h-full"
        style={{
          transformStyle: "preserve-3d",
          transform: "perspective(950px) rotateX(0deg) rotateY(0deg) translate3d(0, 0, 0)",
        }}
      >
        {children}
      </div>
    </div>
  );
}
