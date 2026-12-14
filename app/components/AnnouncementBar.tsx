"use client";
import { useLanguage } from "../../lib/language-client";
import { SITE_ANNOUNCEMENT } from "../../lib/site-announcement";

export default function AnnouncementBar({ message = SITE_ANNOUNCEMENT }: { message?: string }) {
  const { t } = useLanguage();
  const text = t(message).trim();
  return <div data-testid="site-announcement" data-active={Boolean(text)} className="site-announcement shrink-0 px-3 text-sm text-amber-200" role={text ? "region" : undefined} aria-label={text ? t("お知らせ") : undefined} aria-hidden={!text || undefined}>
    {text && <div className="site-announcement-window" dir="ltr" tabIndex={0}>
      <span className="sr-only">{text}</span>
      <div aria-hidden="true" className="site-announcement-track" style={{animationDuration:Math.max(18, text.length * 0.35) + "s"}}><span dir="auto">{text}</span></div>
    </div>}
  </div>;
}
