type Candidate = {code: string; expires: number};
const KEY = 'locket:referral:candidate:1';
const WINDOW_MS = 30 * 86400 * 1000;
let memory: Candidate | null = null;
let memoryOnly = false;
export const normalizeReferral = (value: string) => value.trim().toUpperCase();
export const validReferral = (value: string) => /^[A-Z0-9]{6,32}$/.test(value);

function read(): Candidate | null {
  try {
    if (memoryOnly) {
      if (memory && memory.expires <= Date.now()) clearReferral();
      return memory;
    }
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const stored: unknown = JSON.parse(raw);
      if (stored && typeof stored === 'object' && 'code' in stored && 'expires' in stored
        && typeof stored.code === 'string' && typeof stored.expires === 'number'
        && (stored.code === '' || validReferral(stored.code)) && Number.isFinite(stored.expires)) {
        memory = stored as Candidate;
      } else {clearReferral();}
    }
  } catch {/* Keep the candidate in memory when storage is blocked. */}
  if (memory && memory.expires <= Date.now()) clearReferral();
  return memory;
}

export function getReferral(): string {return read()?.code ?? '';}

export function setReferral(value: string) {
  const code = normalizeReferral(value);
  if (code !== '' && !validReferral(code)) return;
  memory = {code, expires: Date.now() + WINDOW_MS};
  try {localStorage.setItem(KEY, JSON.stringify(memory)); memoryOnly = false;}
  catch {memoryOnly = true;}
}

export function clearReferral() {
  memory = null;
  try {localStorage.removeItem(KEY); memoryOnly = false;}
  catch {memoryOnly = true;}
}

export function captureReferral(search: string) {
  if (read()) return;
  const value = new URLSearchParams(search).get('ref');
  if (value && validReferral(normalizeReferral(value))) setReferral(value);
}
