import type { ReactNode } from "react";

interface SpatialTiltProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  liftPx?: number;
}

/** Antes inclinava o card em 3D; agora só sobe 2 px ao passar o mouse (identidade da marca). */
export function SpatialTilt({ children, className = "" }: SpatialTiltProps) {
  return <div className={`transition-transform duration-200 hover:-translate-y-0.5 motion-reduce:transition-none ${className}`}>{children}</div>;
}
