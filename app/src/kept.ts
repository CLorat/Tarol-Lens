/** What this browser remembers of the page between two visits; nothing where it doesn't allow it. */
export function kept<T>(key: string, otherwise: T): T { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : otherwise; } catch { return otherwise; } }
export function keep(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not allowed here */ } }
