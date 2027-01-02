/**
 * Parse an ISO timestamp string treating naive timestamps (no Z / ±HH:MM) as UTC.
 */
export function parseUtcMs(isoVal) {
  if (!isoVal) return NaN;
  let raw = String(isoVal).trim();
  if (!raw) return NaN;
  // Normalize SQLite/Postgres space separator ("2027-01-02 03:45:00") to ISO "T"
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(raw)) {
    raw = raw.replace(' ', 'T');
  }
  if (!raw.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(raw) && !/[+-]\d{4}$/.test(raw)) {
    raw = `${raw}Z`;
  }
  return Date.parse(raw);
}

/**
 * Format an ISO UTC timestamp into the device's local clock time (e.g., "09:15 AM").
 */
export function formatLocalMessageTime(isoVal, fallback = '') {
  const ms = parseUtcMs(isoVal);
  if (!Number.isNaN(ms) && ms > 0) {
    try {
      return new Date(ms).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      // Fallback below
    }
  }
  return fallback || '';
}

/**
 * Format a chat-list preview timestamp: local time if today, "Yesterday", or short date.
 */
export function formatLocalPreviewTime(isoVal, fallback = '') {
  const ms = parseUtcMs(isoVal);
  if (Number.isNaN(ms) || ms <= 0) return fallback || '';
  try {
    const dt = new Date(ms);
    const now = new Date();
    const isSameDay =
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate();
    if (isSameDay) {
      return dt.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
      dt.getFullYear() === yesterday.getFullYear() &&
      dt.getMonth() === yesterday.getMonth() &&
      dt.getDate() === yesterday.getDate();
    if (isYesterday) return 'Yesterday';
    return dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return fallback || '';
  }
}
