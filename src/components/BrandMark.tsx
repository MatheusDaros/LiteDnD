import Image from "next/image";

export function BrandMark({ size = 24 }: { size?: number }) {
  return <span className="brand-mark">
    <Image src="/litednd-mark.svg" width={size} height={size} alt="" unoptimized />
  </span>;
}
