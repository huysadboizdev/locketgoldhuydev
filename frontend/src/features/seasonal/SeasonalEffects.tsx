import type { CSSProperties } from 'react';
import { Flower2, Ghost, Snowflake, Star } from 'lucide-react';
import { useSeasonal } from './SeasonalProvider';
import type { SeasonId } from './types';

function Particle({ season, index }: { season: SeasonId; index: number }) {
  if (season === 'christmas') return <Snowflake />;
  if (season === 'halloween') return index % 3 ? <Star /> : <Ghost />;
  if (season === 'vietnam_women' || season === 'women_day' || season === 'tet') return <Flower2 />;
  if (season === 'mid_autumn' && index % 3 === 0) return <img src="/seasonal/mid_autumn-icon.svg" alt="" width="24" height="24" />;
  return <Star />;
}

/** CSS-only ambient motion. Never mounted over an open checkout or admin page. */
export function SeasonalEffects() {
  const { season, effectsEnabled, checkoutActive } = useSeasonal();
  if (!season || !effectsEnabled || checkoutActive) return null;
  return <div className="seasonal-effects" data-seasonal-effects={season} aria-hidden="true">
    {Array.from({ length: 28 }, (_, i) => <span key={i} className="seasonal-particle" style={{
      '--particle-x': `${(i * 37 + 9) % 100}%`,
      '--particle-size': `${10 + (i * 7) % 12}px`,
      '--particle-duration': `${12 + (i * 3) % 11}s`,
      '--particle-delay': `${-((i * 17) % 23)}s`,
      '--particle-drift': `${((i * 19) % 100) - 50}px`,
      '--particle-turn': `${i % 2 ? 150 : -120}deg`,
    } as CSSProperties}><Particle season={season} index={i} /></span>)}
  </div>;
}
