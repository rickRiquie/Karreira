import { useEffect, useRef, useState } from "react";
import { animate } from "framer-motion";

interface AnimatedNumberProps {
  value: number;
  className?: string;
}

export function AnimatedNumber({ value, className }: AnimatedNumberProps) {
  const safeValue = Number.isFinite(value) ? Math.round(value) : 0;
  const [display, setDisplay] = useState(safeValue);
  const currentRef = useRef(safeValue);

  useEffect(() => {
    const from = currentRef.current;
    if (from === safeValue) {
      setDisplay(safeValue);
      return;
    }

    const controls = animate(from, safeValue, {
      duration: 0.65,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        const rounded = Math.round(latest);
        currentRef.current = rounded;
        setDisplay(rounded);
      },
      onComplete: () => {
        currentRef.current = safeValue;
        setDisplay(safeValue);
      },
    });

    return () => controls.stop();
  }, [safeValue]);

  return <span className={className}>{display}</span>;
}
