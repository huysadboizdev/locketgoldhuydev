import { describe, expect, it } from 'vitest';
import { normalizeSpotifyProfileLink } from '../utils/spotify';

describe('Spotify profile link from the app share sheet', () => {
  it('extracts the UID from a full copied link with tracking parameters', () => {
    expect(normalizeSpotifyProfileLink('https://open.spotify.com/user/31jgy24zc3t54bsdlh6x32yvr3ru?si=Rly2euAaQE6oP96AZe3y8Q&utm_source=copy-link'))
      .toBe('31jgy24zc3t54bsdlh6x32yvr3ru');
  });
  it.each(['listener', 'spotify:user:listener', 'https://open.spotify.com/playlist/abc',
    'https://open.spotify.com/track/abc', 'https://example.com/user/listener'])('rejects non-profile links: %s', (value) => {
    expect(normalizeSpotifyProfileLink(value)).toBeNull();
  });
});
