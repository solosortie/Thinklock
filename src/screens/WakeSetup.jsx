import { useState } from 'react';
import { AlertCircle, ArrowLeft, Check, Copy, Loader2, Power, Trash2 } from 'lucide-react';
import { Sheet } from '../components/controls.jsx';
import { LinuxLogo, MacLogo, OsLogo, WindowsLogo } from '../components/OsIcons.jsx';
import { copyText } from '../lib/clipboard.js';
import { getSetupGuide, getWakeSummary, normalizePlatform } from '../lib/platform.js';
import { toHHMM } from '../lib/time.js';

function CopyBtn({ text, getToken, label = 'Copy' }) {
  const [state, setState] = useState('idle'); // 'idle' | 'copied' | 'failed'

  const handleCopy = async () => {
    const ok = await copyText(text, getToken);
    setState(ok ? 'copied' : 'failed');
    setTimeout(() => setState('idle'), 1700);
  };

  return (
    <button
      type="button"
      className={`cmd-copy ${state === 'copied' ? 'is-copied' : ''} ${state === 'failed' ? 'is-failed' : ''}`}
      onClick={handleCopy}
      aria-label={label}
      title={state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed, select text' : label}
    >
      {state === 'copied' ? (
        <Check size={13} />
      ) : state === 'failed' ? (
        <AlertCircle size={13} />
      ) : (
        <Copy size={13} />
      )}
      <span>{state === 'copied' ? 'Copied' : state === 'failed' ? 'Failed' : 'Copy'}</span>
    </button>
  );
}

const OS_TABS = [
  { id: 'linux', label: 'Linux', Logo: LinuxLogo },
  { id: 'windows', label: 'Windows', Logo: WindowsLogo },
  { id: 'macos', label: 'macOS', Logo: MacLogo },
];

export default function WakeSetup({
  wakeStatus,
  isFrameless,
  getToken,
  onRunAwakeAction,
  onApplyKdeRule,
  onBack,
  onClose,
}) {
  const detected = normalizePlatform(wakeStatus?.platform);
  const defaultOs = detected === 'linux' || detected === 'windows' || detected === 'macos' ? detected : 'web';
  const [selectedOs, setSelectedOs] = useState(defaultOs);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState(null);

  const summary = getWakeSummary(wakeStatus);
  const guide = getSetupGuide(selectedOs, wakeStatus);
  const isCurrent = selectedOs === defaultOs;
  const canOneClick = Boolean(isCurrent && wakeStatus?.serverManaged && wakeStatus?.canOneClick);
  const showKdeButton = Boolean(
    isCurrent && !isFrameless && wakeStatus?.serverManaged && wakeStatus?.isKde && !wakeStatus?.shellAvailable
  );

  const triggerAction = async (kind) => {
    setBusy(kind);
    setFeedback(null);
    const res = await onRunAwakeAction(kind);
    setBusy('');
    if (res) setFeedback({ ok: Boolean(res.ok), text: res.message || (res.ok ? 'Done.' : 'Setup failed.') });
  };

  const triggerKdeRule = async () => {
    setBusy('rule');
    setFeedback(null);
    const res = await onApplyKdeRule(false);
    setBusy('');
    if (res) setFeedback({ ok: Boolean(res.ok), text: res.message });
  };

  return (
    <Sheet
      title="AWAKE"
      onClose={onClose}
      headerStart={
        <button type="button" className="icon-btn back-btn" onClick={onBack} aria-label="Back to settings">
          <ArrowLeft size={16} />
        </button>
      }
    >
      {(requestClose) => (
        <div className="setup-stack">
          <div className={`setup-hero is-${isCurrent ? summary.tone : 'off'}`}>
            <span className="setup-hero-icon">
              <OsLogo os={selectedOs} size={18} />
            </span>
            <div className="setup-hero-copy">
              <div className="setup-hero-top">
                <strong>{guide.title}</strong>
                {isCurrent && (
                  <span className={`wake-badge is-${summary.tone}`}>
                    <i />
                    {summary.badge}
                  </span>
                )}
              </div>
              <span className="setup-hero-sub">
                {isCurrent
                  ? wakeStatus?.active && wakeStatus?.nextWakeAt
                    ? `${summary.detail} Next wake: ${toHHMM(wakeStatus.nextWakeAt)}.`
                    : summary.detail
                  : 'Reference guide for this OS'}
              </span>
              {isCurrent && guide.meta.length > 0 && (
                <div className="hw-chips">
                  {guide.meta.map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {canOneClick && (
            <div className="oneclick-bar">
              {wakeStatus.active ? (
                <>
                  <button
                    type="button"
                    className="btn ghost oneclick-main"
                    disabled={Boolean(busy)}
                    onClick={() => triggerAction('install')}
                  >
                    {busy === 'install' ? <Loader2 size={15} className="spin-icon" /> : <Power size={15} />}
                    <span>{busy === 'install' ? 'Re-running...' : 'Re-run setup'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={Boolean(busy)}
                    onClick={() => triggerAction('uninstall')}
                  >
                    {busy === 'uninstall' ? <Loader2 size={15} className="spin-icon" /> : <Trash2 size={15} />}
                    <span>Disable</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn primary oneclick-main"
                  disabled={Boolean(busy)}
                  onClick={() => triggerAction('install')}
                >
                  {busy === 'install' ? <Loader2 size={15} className="spin-icon" /> : <Power size={15} />}
                  <span>{busy === 'install' ? 'Setting up AWAKE...' : 'Enable AWAKE'}</span>
                </button>
              )}
            </div>
          )}

          {feedback && (
            <p className={`setup-feedback ${feedback.ok ? 'is-ok' : 'is-err'}`}>{feedback.text}</p>
          )}

          {guide.hint && <p className="setup-hint">{guide.hint}</p>}

          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">{canOneClick ? 'Manual setup' : 'Setup'}</span>
            </div>
            <ol className="setup-steps">
              {guide.steps.map((step, i) => (
                <li key={step.label}>
                  <span className="step-badge">{i + 1}</span>
                  <div className="step-body">
                    <span className="step-label">{step.label}</span>
                    {step.cmd && (
                      <div className="cmd-box">
                        <code>{step.cmd}</code>
                        <CopyBtn text={step.cmd} getToken={getToken} label={`Copy: ${step.label}`} />
                      </div>
                    )}
                    {step.text && <p className="step-text">{step.text}</p>}
                  </div>
                </li>
              ))}
            </ol>
            <p className="setup-note">{guide.note}</p>
          </div>

          {!isFrameless && isCurrent && wakeStatus?.serverManaged && !wakeStatus?.shellAvailable && (
            <div className="panel-card">
              <div className="card-head">
                <span className="card-title">Frameless rounded card</span>
              </div>
              <p className="step-text">
                Drop the OS titlebar and drag the top bar or sky header directly:
              </p>
              <div className="cmd-box">
                <code>{wakeStatus.shellInstallCmd}</code>
                <CopyBtn text={wakeStatus.shellInstallCmd} getToken={getToken} label="Copy window shell command" />
              </div>
              {showKdeButton && (
                <button
                  type="button"
                  className="btn ghost kde-rule-btn"
                  disabled={Boolean(busy)}
                  onClick={triggerKdeRule}
                >
                  {busy === 'rule' ? 'Applying...' : 'Hide KDE window border now'}
                </button>
              )}
            </div>
          )}

          <div className="os-switcher" role="radiogroup" aria-label="Operating system guide">
            {OS_TABS.map(({ id, label, Logo }) => (
              <button
                type="button"
                key={id}
                role="radio"
                aria-checked={selectedOs === id}
                className={selectedOs === id ? 'is-active' : ''}
                onClick={() => {
                  setSelectedOs(id);
                  setFeedback(null);
                }}
              >
                <Logo size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="sheet-actions">
            <button type="button" className="btn primary" onClick={requestClose}>
              <Check size={16} strokeWidth={2.5} />
              <span>Done</span>
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
