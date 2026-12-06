// The one yellow square of the Ekle panel: something is alive now, or something needs you.
export const Alive = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={`block size-[9px] flex-none bg-yellow ${className}`} />
);
