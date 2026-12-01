import { useState } from 'react';

const button =
  'border border-ink px-4 py-2 font-mono text-xs font-medium uppercase tracking-widest transition hover:bg-ink hover:text-paper';

/** Copies the share link of a trip stored on the server. */
export function ShareButton({ url }: { url: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      setState('failed'); // clipboard blocked: the link is shown so it can be copied by hand
    }
    setTimeout(() => setState('idle'), 2500);
  };
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {state === 'failed' && <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="w-72 border border-ink bg-paper px-2 py-1.5 font-mono text-xs" aria-label="Share link" />}
      <button onClick={copy} className={button} aria-live="polite">
        {state === 'copied' ? 'Link copied ✓' : 'Share link'}
      </button>
    </div>
  );
}

/** Shown on a trip opened from someone else's link: read-only, with a way to keep a copy. */
export function SharedBanner({ onSave, onPlanOwn, saved }: { onSave: () => void; onPlanOwn: () => void; saved: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border border-ink bg-mark px-5 py-4 text-black">
      <p className="font-mono text-xs font-medium uppercase tracking-widest">
        A trip shared with you · changes you make here are not saved
      </p>
      <div className="flex gap-3">
        <button onClick={onSave} disabled={saved} className={`${button} border-black bg-black text-white disabled:opacity-60`}>
          {saved ? 'Saved to My trips ✓' : 'Save to My trips'}
        </button>
        <button onClick={onPlanOwn} className={button}>
          Plan your own
        </button>
      </div>
    </div>
  );
}
