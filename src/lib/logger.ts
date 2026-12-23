/**
 * Zero-dependency structured JSON logger with automatic sensitive-field redaction.
 * Safe for Docker stdout, Netlify function logs, and local development.
 */
const REDACT_KEY_PATTERN =
  /(pass(word|phrase)?|secret|token|cookie|authorization|api[-_]?key|database_url|connectionstring|dsn|credential)/i;

const REDACT_URL_PATTERN = /(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+(@)/gi;

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (typeof value === 'string') {
    return value.replace(REDACT_URL_PATTERN, '$1[REDACTED]$2');
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message.replace(REDACT_URL_PATTERN, '$1[REDACTED]$2'),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export type LogLevel = 'info' | 'warn' | 'error';

export function logEvent(
  level: LogLevel,
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: 'gymniti',
    event,
    ...(redactValue(meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}
