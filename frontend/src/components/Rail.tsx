import React, { ReactNode } from "react";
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
      <div className="flex items-center justify-between mb-4 pr-1">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
        </div>
        <button
          onClick={handleSeeAll}
          data-testid={`${testid}-see-all`}
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors cursor-pointer"
        >
          {t("see_all", "See all")} <ChevronRight size={13} />
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5 w-full min-w-0">
        {children}
      </div>
    </section>
  );
}

export default Rail;
