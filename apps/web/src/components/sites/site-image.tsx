import Image from "next/image";

/** Our own files and YouTube stills go through the optimiser; next.config lists the same hosts. */
const FILES = process.env.NEXT_PUBLIC_FILES_BASE_URL;

function canOptimise(src: string): boolean {
  return (
    src.startsWith("/") ||
    src.startsWith("https://img.youtube.com/") ||
    Boolean(FILES && src.startsWith(`${FILES}/`))
  );
}

/**
 * A site picture. A pasted address from any other host is shown as it is:
 * next/image throws on a host it doesn't know, which would take the whole
 * page down over one photo. Nothing is drawn for an empty address.
 */
export function SiteImage({
  src,
  alt,
  width,
  height,
  className,
  priority,
  sizes,
}: {
  src?: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  if (!src || src.startsWith("storage:")) return null;
  // Sites made before 2026-12 point at the template's first folder.
  const url = src.replace(/^\/sites\/placeholders\//, "/site-templates/");
  return (
    <Image
      src={url}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      priority={priority}
      unoptimized={!canOptimise(url)}
      className={className}
    />
  );
}
