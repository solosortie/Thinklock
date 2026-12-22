/**
 * Multi-layer clipboard copy helper.
 * Order: native Qt shell clipboard -> async Clipboard API -> execCommand textarea -> local /api/copy.
 */
export async function copyText(text, getToken) {
  const value = String(text ?? '');
  if (!value) return false;

  // 1. Native QtWebEngine bridge (works directly on Wayland, X11, Windows, macOS)
  if (typeof window !== 'undefined' && typeof window.thinklockShell?.copyText === 'function') {
    try {
      const ok = await window.thinklockShell.copyText(value);
      if (ok) return true;
    } catch {
      /* fall through */
    }
  }

  // 2. Standard async browser Clipboard API
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      /* fall through */
    }
  }

  // 3. Legacy execCommand fallback (works when Clipboard API is blocked by permissions or non-HTTPS)
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) return true;
    } catch {
      /* fall through */
    }
  }

  // 4. Local server OS clipboard helper (wl-copy / xclip / xsel / pbcopy / clip)
  if (typeof fetch === 'function') {
    try {
      const token = typeof getToken === 'function' ? await getToken() : '';
      const r = await fetch('/api/copy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-ThinkLock-Token': token } : {}),
        },
        body: JSON.stringify({ text: value }),
      });
      if (r.ok) {
        const data = await r.json().catch(() => null);
        if (data?.ok) return true;
      }
    } catch {
      /* ignore */
    }
  }

  return false;
}
