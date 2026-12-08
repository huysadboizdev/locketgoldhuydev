/** Pro fulfillment uses supplied recipient information, never a verified Gold status. */
export function normalizeProRecipient(raw: string): string | null {
  if (typeof raw !== 'string' || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  const value = raw.trim();
  if (!value || value.length > 500) return null;
  const username = /^@?([A-Za-z0-9_.-]{1,64})$/.exec(value);
  if (username) return ['.', '..'].includes(username[1]) ? null : username[1];
  // Match the original authority/path before URL parsing can remove ports or dot segments.
  const link = /^(?:https:\/\/)?(?:www\.)?(locket\.cam|locket\.camera)\/([^?#\s]+)$/i.exec(value);
  if (!link) return null;
  const host = link[1].toLowerCase();
  if (host === 'locket.cam') {
    const profile = /^([A-Za-z0-9_.-]{1,64})\/?$/.exec(link[2]);
    return profile && !['.', '..'].includes(profile[1]) ? `https://locket.cam/${profile[1]}` : null;
  }
  const invitation = /^links\/([A-Za-z0-9_-]{1,256})\/?$/.exec(link[2]);
  return invitation ? `https://locket.camera/links/${invitation[1]}` : null;
}
