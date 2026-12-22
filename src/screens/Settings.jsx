import { Bell, BellRing, ChevronRight, Clock, Play, Volume1, Volume2, VolumeX } from 'lucide-react';
import { Sheet, Slider, SnoozeControl, Toggle } from '../components/controls.jsx';
import { OsLogo } from '../components/OsIcons.jsx';
import { TONES, playTone } from '../lib/audio.js';
import { TONE_ICONS } from '../lib/icons.js';
import { getWakeSummary, normalizePlatform } from '../lib/platform.js';

export default function Settings({ settings, wakeStatus, update, onTest, onOpenSetup, onClose }) {
  const { volume, tone } = settings;
  const Icon = volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;
  const canNotify = typeof window !== 'undefined' && 'Notification' in window;
  const wake = getWakeSummary(wakeStatus);
  const osId = normalizePlatform(wakeStatus?.platform);

  const toggleNotify = async (on) => {
    if (on && canNotify && Notification.permission !== 'granted') {
      if ((await Notification.requestPermission()) !== 'granted') return;
    }
    update({ notify: on });
  };

  return (
    <Sheet title="Settings" onClose={onClose}>
      {(requestClose) => (
        <div className="settings-stack">
          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">Volume</span>
              <span className="card-meta tabular">{volume}%</span>
            </div>
            <Slider
              label="Volume"
              value={volume}
              icon={<Icon size={16} />}
              onChange={(v) => update({ volume: v })}
              onCommit={() => playTone(tone, volume)}
            />
          </div>

          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">Default sound</span>
            </div>
            <div className="sound-grid" role="radiogroup" aria-label="Default sound">
              {TONES.map((t) => {
                const ToneIcon = TONE_ICONS[t.id];
                return (
                  <button
                    type="button"
                    key={t.id}
                    role="radio"
                    aria-checked={tone === t.id}
                    title={t.hint}
                    onClick={() => {
                      update({ tone: t.id });
                      playTone(t.id, volume);
                    }}
                  >
                    <span className="tile-icon">
                      <ToneIcon size={16} />
                    </span>
                    <span className="tile-name">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="panel-card">
            <div className="card-head">
              <span className="card-title">Default snooze</span>
            </div>
            <SnoozeControl
              label="Default snooze"
              value={settings.snooze}
              onChange={(v) => update({ snooze: v })}
            />
          </div>

          <div className="panel-card flush">
            <div className="pref-row">
              <span className="pref-label">
                <span className="pref-icon">
                  <Clock size={15} />
                </span>
                <span>12-hour clock</span>
              </span>
              <Toggle checked={settings.hour12} onChange={(v) => update({ hour12: v })} label="12-hour clock" />
            </div>

            {canNotify && (
              <div className="pref-row">
                <span className="pref-label">
                  <span className="pref-icon">
                    <Bell size={15} />
                  </span>
                  <span>Notifications</span>
                </span>
                <Toggle checked={settings.notify} onChange={toggleNotify} label="Notifications" />
              </div>
            )}
          </div>

          <button
            type="button"
            className={`wake-card is-${wake.tone}`}
            onClick={() => {
              requestClose();
              setTimeout(() => onOpenSetup(), 180);
            }}
          >
            <span className={`awake-dot-wrap is-${wake.tone}`} aria-hidden="true">
              <i className="awake-dot" />
            </span>
            <span className="wake-card-copy">
              <strong>AWAKE</strong>
              <small>
                <OsLogo os={osId} size={11} />
                <span>{wake.subtitle}</span>
              </small>
            </span>
            <span className={`wake-badge is-${wake.tone}`}>
              <i />
              {wake.badge}
            </span>
            <ChevronRight size={15} className="wake-chevron" />
          </button>

          <div className="sheet-actions">
            <button type="button" className="btn primary" onClick={onTest}>
              <Play size={15} fill="currentColor" />
              <BellRing size={15} />
              <span>Test alarm</span>
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
