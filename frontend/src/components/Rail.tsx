import { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/context/LanguageContext";

export interface RailProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  seeAllHref?: string;
  onSeeAll?: () => void;
  testid?: string;
}

export function Rail({
  title,
  subtitle,
  children,
  seeAllHref,
  onSeeAll,
  testid = "rail",
}: RailProps) {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const handleSeeAll = () => {
    if (onSeeAll) {
      onSeeAll();
    } else if (seeAllHref) {
      navigate(seeAllHref);
    } else {
      navigate("/search");
    }
  };

  return (
    <section className="mb-10" data-testid={testid}>
      <div className="flex items-center justify-between gap-2 mb-4 pr-1">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
            {title}
          </h2>
          {subtitle && <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 truncate">{subtitle}</p>}
        </div>
        {(seeAllHref || onSeeAll) && (
          <button
            onClick={handleSeeAll}
            data-testid={`${testid}-see-all`}
            className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors cursor-pointer shrink-0 py-1 touch-manipulation"
          >
            {t("see_all", "See all")} <ChevronRight size={13} />
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 w-full min-w-0">
        {children}
      </div>
    </section>
  );
}

export default Rail;
