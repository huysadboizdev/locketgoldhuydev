import React from 'react';
import { Pause, Play, Sparkles } from 'lucide-react';
import { useSeasonal } from './SeasonalProvider';
import { SEASON_DESIGNS } from './designs';

export function SeasonalBanner({ compact = false }: { compact?: boolean }) {
  const { season, greeting, effectsEnabled, effectsAvailable, motionReduced, toggleEffects } = useSeasonal();
  if (!season) return null;
  return <div className={`seasonal-banner ${compact ? 'seasonal-banner--compact' : ''}`}>
    <img src={`/seasonal/${season}-icon.svg`} alt="" width="36" height="36" aria-hidden="true" />
    <div className="seasonal-banner-copy"><span className="seasonal-kicker">{SEASON_DESIGNS[season].name}</span><p>{greeting}</p></div>
    <button type="button" onClick={toggleEffects} className="seasonal-motion-toggle" disabled={!effectsAvailable} aria-pressed={effectsEnabled}
      aria-label={motionReduced ? 'Hiệu ứng đã giảm theo thiết bị' : !effectsAvailable ? 'Hiệu ứng đã tắt bởi quản trị viên' : effectsEnabled ? 'Tắt hiệu ứng lễ hội' : 'Bật hiệu ứng lễ hội'}
      title={motionReduced ? 'Thiết bị đang bật giảm chuyển động' : !effectsAvailable ? 'Quản trị viên đã tắt hiệu ứng' : effectsEnabled ? 'Tắt hiệu ứng' : 'Bật hiệu ứng'}>
      {effectsEnabled ? <Pause size={14} /> : <Play size={14} />}<span>{!effectsAvailable ? 'Tĩnh' : effectsEnabled ? 'Đang bật' : 'Đã tắt'}</span>
    </button>
  </div>;
}

export function SeasonalGarland() {
  const { season } = useSeasonal();
  if (!season) return null;
  return <div className="seasonal-garland" aria-hidden="true">
    {Array.from({ length: 9 }, (_, i) => <span key={i} style={{ '--i': i } as React.CSSProperties}>
      {i % 3 === 1 ? <img src={`/seasonal/${season}-icon.svg`} alt="" width="34" height="34" /> : <i />}
    </span>)}
  </div>;
}

export function SeasonalHeroArt() {
  const { season } = useSeasonal();
  if (!season) return null;
  return <div className="seasonal-art-stage">
    <div className="seasonal-art-orbit" aria-hidden="true" />
    <div className="seasonal-art-caption"><Sparkles size={13} /><span>Một mùa mới. Thêm kết nối.</span></div>
    <img className="seasonal-hero-art" src={`/seasonal/${season}.svg`} alt={`Minh họa ${SEASON_DESIGNS[season].name} cùng Locket Gold Huy Dev`}
      width="560" height="600" fetchPriority="high" />
    <div className="seasonal-art-tag"><span className="seasonal-art-dot" />{SEASON_DESIGNS[season].motif}</div>
    <div className="seasonal-sparks" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <span key={i} style={{ '--i': i } as React.CSSProperties} />)}</div>
  </div>;
}
