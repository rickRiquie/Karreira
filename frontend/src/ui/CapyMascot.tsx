import { capyImage, type CapyPose } from "./capyPoses";

/** Capivara ilustrada em 2D, uma imagem por pose. Sem `alt`, é decorativa. */
export function CapyMascot({
  pose,
  alt = "",
  size = 64,
  className = "",
}: {
  pose: CapyPose;
  alt?: string;
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={capyImage(pose)}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      className={`shrink-0 aspect-square object-contain select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
