import React, { useState } from 'react';
import { t } from '@/core/i18n';
import { RETENTION_PRESET_DAYS } from '@/core/retention';
import { RestoreIcon, ShieldIcon } from '@/ui/Icons';

interface OnboardingFlowProps {
  retentionDays: number;
  onSelectRetention: (days: number) => Promise<void>;
  onOpenGoogleSync: () => Promise<void>;
  onFinish: () => Promise<void>;
}

export function OnboardingFlow({
  retentionDays,
  onSelectRetention,
  onOpenGoogleSync,
  onFinish,
}: OnboardingFlowProps): React.ReactElement {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [demoNote, setDemoNote] = useState('');
  const [savedDemoNote, setSavedDemoNote] = useState('');
  const [demoWiped, setDemoWiped] = useState(false);
  const [demoRestored, setDemoRestored] = useState(false);

  const handleDemoChange = (val: string) => {
    setDemoNote(val);
    if (val.trim()) {
      setSavedDemoNote(val);
      setDemoWiped(false);
      setDemoRestored(false);
    }
  };

  const handleDemoWipe = () => {
    const snapshot = demoNote.trim() || 'I built reliable tools for distributed teams and care deeply about user privacy.';
    setSavedDemoNote(snapshot);
    setDemoNote('');
    setDemoWiped(true);
    setDemoRestored(false);
  };

  const handleDemoRestore = () => {
    if (!savedDemoNote) return;
    setDemoNote(savedDemoNote);
    setDemoWiped(false);
    setDemoRestored(true);
  };

  return (
    <section
      className="dv-panel"
      data-testid="dv-onboarding-card"
      role="region"
      aria-label={t('welcomeTitle', 'Welcome to FormUndo — 3 quick steps')}
      style={{
        marginBottom: 16,
        border: '1.5px solid #000000',
        background: '#F6F4F1',
      }}
    >
      <div className="dv-panel-head" style={{ marginBottom: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>
            {t('welcomeTitle', 'Welcome to FormUndo — 3 quick steps')}
          </h3>
          <span className="dv-muted-note" aria-current="step">
            Step {step} of 3
          </span>
        </div>
        <button
          type="button"
          className="dv-btn dv-btn-ghost dv-btn-sm"
          onClick={() => void onFinish()}
        >
          Skip
        </button>
      </div>

      {step === 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p className="dv-panel-sub" style={{ margin: 0 }}>
            <strong>1. {t('welcomeStep1', 'Try it on a demo form')}:</strong> Type a sentence below,
            click <em>Simulate accidental clear</em>, then restore it in one click.
          </p>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <span style={{ fontWeight: 600 }}>Demo job application answer</span>
            <textarea
              className="dv-input"
              data-testid="dv-demo-note"
              rows={2}
              placeholder="Type a short answer here (or click Simulate accidental clear)..."
              value={demoNote}
              onChange={(e) => handleDemoChange(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="dv-btn dv-btn-sm"
              data-testid="dv-demo-wipe"
              onClick={handleDemoWipe}
            >
              Simulate accidental clear
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              data-testid="dv-demo-restore"
              disabled={!savedDemoNote}
              onClick={handleDemoRestore}
            >
              <RestoreIcon size={13} />
              <span>{t('restoreBtn', 'Restore')}</span>
            </button>
            {demoWiped ? (
              <span className="dv-muted-note">Cleared — click Restore to get it back.</span>
            ) : demoRestored ? (
              <span className="dv-badge dv-badge-success">Restored!</span>
            ) : null}
          </div>
          <div className="dv-row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
            <button
              type="button"
              className="dv-btn dv-btn-primary dv-btn-sm"
              data-testid="dv-onboarding-next"
              onClick={() => setStep(2)}
            >
              Next: Draft time →
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p className="dv-panel-sub" style={{ margin: 0 }}>
            <strong>2. {t('welcomeStep2', 'Choose how long to keep drafts')}:</strong> Temporary
            drafts delete automatically after this window. Saved Profile links never expire.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Draft retention presets">
            {RETENTION_PRESET_DAYS.map((days) => {
              const active = retentionDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  data-testid={`dv-onboarding-retention-${days}`}
                  aria-pressed={active}
                  className={`dv-btn dv-btn-sm ${active ? 'dv-btn-brand' : ''}`}
                  onClick={() => void onSelectRetention(days)}
                >
                  {days} {days === 1 ? 'day' : 'days'}
                  {days === 3 ? ' (Default)' : ''}
                </button>
              );
            })}
          </div>
          <div className="dv-row" style={{ marginTop: 4 }}>
            <button type="button" className="dv-btn dv-btn-sm" onClick={() => setStep(1)}>
              ← Back
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-primary dv-btn-sm"
              data-testid="dv-onboarding-next"
              onClick={() => setStep(3)}
            >
              Next: Backup &amp; sync →
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p className="dv-panel-sub" style={{ margin: 0 }}>
            <strong>3. {t('welcomeStep3', 'Optional Google Drive sync')}:</strong> Everything stays
            encrypted on this device by default. Optionally connect your own Google Drive hidden app
            folder (<code className="dv-mono">drive.appdata</code>) so reinstalling never loses your
            profile or drafts. FormUndo runs zero servers.
          </p>
          <div className="dv-row" style={{ marginTop: 4, flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="dv-btn dv-btn-sm" onClick={() => setStep(2)}>
              ← Back
            </button>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="dv-btn dv-btn-brand dv-btn-sm"
                data-testid="dv-onboarding-connect-google"
                onClick={() => void onOpenGoogleSync()}
              >
                <ShieldIcon size={13} />
                <span>{t('connectGoogleDrive', 'Connect Google Drive')}</span>
              </button>
              <button
                type="button"
                className="dv-btn dv-btn-primary dv-btn-sm"
                data-testid="dv-onboarding-finish"
                onClick={() => void onFinish()}
              >
                {t('finishLocalOnly', 'Keep local only & finish')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
