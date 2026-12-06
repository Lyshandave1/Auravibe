import { useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function Rail({ title, subtitle, children, testid = "rail" }) {
  const scrollRef = useRef(null);
  const scroll = (dir) => {
    if (scrollRef.current) {
      scrollRef.current.scrollBy({ left: dir * 600, behavior: "smooth" });
    }
  };
  return (
    <section className="mb-10" data-testid={testid}>
      <div className="flex items-end justify-between mb-4 pr-1">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">{title}</h2>
          {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
        </div>
        <div className="hidden md:flex gap-2">
          <button onClick={() => scroll(-1)} data-testid={`${testid}-prev`} className="w-8 h-8 rounded-full bg-accent hover:bg-secondary text-foreground flex items-center justify-center transition-colors" aria-label="Scroll left">
            <ChevronLeft size={18} />
          </button>
          <button onClick={() => scroll(1)} data-testid={`${testid}-next`} className="w-8 h-8 rounded-full bg-accent hover:bg-secondary text-foreground flex items-center justify-center transition-colors" aria-label="Scroll right">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div ref={scrollRef} className="flex gap-5 overflow-x-auto scrollbar-hide pb-2 -mx-1 px-1">
        {children}
      </div>
    </section>
  );
}
