/** Minimal monochrome OS brand marks (sized via props, inherits currentColor). */

export function LinuxLogo({ size = 14, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2.2c-2.3 0-3.7 1.7-3.7 4.1 0 1.4.3 2.5-.2 3.5-1.1 2-2.7 4.4-2.7 6.8 0 1.3.5 2.4 1.3 3.1-.3.3-.6.5-1.1.6-.6.1-1 .6-.9 1.1.1.6.7.9 1.6.9 1.3 0 2.5-.3 3.3-.9.7.3 1.5.4 2.4.4s1.7-.1 2.4-.4c.8.6 2 .9 3.3.9.9 0 1.5-.3 1.6-.9.1-.5-.3-1-.9-1.1-.5-.1-.8-.3-1.1-.6.8-.7 1.3-1.8 1.3-3.1 0-2.4-1.6-4.8-2.7-6.8-.5-1-.2-2.1-.2-3.5 0-2.4-1.4-4.1-3.7-4.1zm-1.4 3.5c.4 0 .7.4.7.9s-.3.9-.7.9-.7-.4-.7-.9.3-.9.7-.9zm2.8 0c.4 0 .7.4.7.9s-.3.9-.7.9-.7-.4-.7-.9.3-.9.7-.9zm-1.4 2.3c.7 0 1.7.4 1.7.9 0 .4-.9 1-1.7 1s-1.7-.6-1.7-1c0-.5 1-.9 1.7-.9zm0 3.2c1.8 0 3.2 2.3 3.2 4.9 0 1.8-.9 3.1-3.2 3.1s-3.2-1.3-3.2-3.1c0-2.6 1.4-4.9 3.2-4.9z" />
    </svg>
  );
}

export function WindowsLogo({ size = 14, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3 5.2L10.8 4v7.2H3V5.2zm8.8-1.4L21 2.4v8.8h-9.2V3.8zM3 12.6h7.8V19.8L3 18.6v-6zm8.8 0H21v8.8l-9.2-1.4v-7.4z" />
    </svg>
  );
}

export function MacLogo({ size = 14, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M16.36 12.64c-.02-2.25 1.84-3.34 1.92-3.39-1.05-1.53-2.68-1.74-3.26-1.77-1.38-.14-2.71.82-3.41.82-.71 0-1.79-.8-2.95-.78-1.51.02-2.91.88-3.69 2.24-1.58 2.74-.4 6.79 1.13 9 .75 1.09 1.64 2.31 2.81 2.27 1.13-.04 1.56-.73 2.92-.73 1.36 0 1.75.73 2.94.71 1.21-.02 1.98-1.1 2.72-2.19.86-1.26 1.21-2.48 1.23-2.54-.03-.01-2.34-.9-2.36-3.57zm-2.24-6.6c.62-.76 1.04-1.8.92-2.85-.9.04-1.99.6-2.63 1.35-.57.66-1.08 1.73-.94 2.75 1 .08 2.02-.51 2.65-1.25z" />
    </svg>
  );
}

export function OsLogo({ os, size = 14, className = '' }) {
  if (os === 'windows') return <WindowsLogo size={size} className={className} />;
  if (os === 'macos' || os === 'darwin' || os === 'ios') return <MacLogo size={size} className={className} />;
  return <LinuxLogo size={size} className={className} />;
}
