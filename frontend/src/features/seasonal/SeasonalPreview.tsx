import { SEASON_DESIGNS } from './designs';
import type { SeasonId } from './types';

/** A local scope: never changes the provider, document theme, storage or live site. */
export function SeasonalPreview({ season, dark = false, mobile = false, greeting }: {
  season: SeasonId; dark?: boolean; mobile?: boolean; greeting?: string;
}) {
  const design = SEASON_DESIGNS[season];
  return <div className={dark ? 'dark' : 'light'}>
    <div className={`seasonal-preview ${mobile ? 'seasonal-preview--mobile' : ''}`} data-season={season} data-preview-mode={dark ? 'dark' : 'light'} data-effects="off">
      <div className="seasonal-preview-top"><img src={`/seasonal/${season}-icon.svg`} alt="" width="28" height="28" /><span>{greeting || design.greeting}</span></div>
      <div className="seasonal-preview-nav"><strong>♡ Locket Gold <small>Huy Dev</small></strong><span>Khoảnh khắc của bạn</span></div>
      <div className="seasonal-preview-hero"><div><span className="seasonal-kicker">{design.eyebrow}</span><h3>{design.headline}</h3>
        <p>{design.message}</p><span className="seasonal-preview-cta">Khám phá Locket Gold ↗</span></div>
        <img src={`/seasonal/${season}.svg`} alt={`Bản xem trước ${design.name}`} width="560" height="600" loading="lazy" />
      </div>
      <div className="seasonal-preview-cards"><div>♡<strong>Locket Gold</strong></div><div>✦<strong>Pro 4 in 1</strong></div><div>▣<strong>Netflix</strong></div></div>
    </div>
  </div>;
}
