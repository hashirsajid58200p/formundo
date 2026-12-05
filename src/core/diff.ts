export interface DiffSegment {
  type: 'equal' | 'added' | 'removed';
  text: string;
}

function tokenize(input: string): string[] {
  if (!input) return [];
  return input.match(/\S+\s*|\s+/g) ?? [];
}

/**
 * Lightweight LCS word-level diff capped for responsive UI rendering.
 */
export function computeWordDiff(previousText: string, currentText: string): DiffSegment[] {
  if (previousText === currentText) {
    return currentText ? [{ type: 'equal', text: currentText }] : [];
  }
  if (!previousText) {
    return currentText ? [{ type: 'added', text: currentText }] : [];
  }
  if (!currentText) {
    return [{ type: 'removed', text: previousText }];
  }

  const a = tokenize(previousText);
  const b = tokenize(currentText);

  // Guard against huge O(N*M) matrices on multi-thousand-word essays
  if (a.length * b.length > 120_000) {
    return [
      { type: 'removed', text: previousText },
      { type: 'added', text: currentText },
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        const down = nextRow[j] ?? 0;
        const right = row[j + 1] ?? 0;
        row[j] = down >= right ? down : right;
      }
    }
  }

  const raw: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ type: 'equal', text: a[i]! });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      raw.push({ type: 'removed', text: a[i]! });
      i += 1;
    } else {
      raw.push({ type: 'added', text: b[j]! });
      j += 1;
    }
  }

  while (i < m) {
    raw.push({ type: 'removed', text: a[i]! });
    i += 1;
  }
  while (j < n) {
    raw.push({ type: 'added', text: b[j]! });
    j += 1;
  }

  // Merge adjacent segments of the same type
  const merged: DiffSegment[] = [];
  for (const seg of raw) {
    const last = merged[merged.length - 1];
    if (last && last.type === seg.type) {
      last.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }

  return merged;
}

export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
