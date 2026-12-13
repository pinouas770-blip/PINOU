import React, {useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>{compact ? 'Installer' : "Installer l'application"}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Share className="h-4 w-4 text-amber-400 shrink-0" />
          <span>{compact ? 'iPhone' : 'Installer sur iPhone'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Installation sur iPhone"
          >
            <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#0F1626] p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-slate-100">
                  Installer sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  aria-label="Fermer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-slate-300">
                <li className="flex gap-3">
                  <span className="font-mono-nums font-bold text-amber-400">
                    1.
                  </span>
                  <span>
                    Appuyez sur le bouton <strong className="text-white">Partager</strong> dans la barre Safari.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono-nums font-bold text-amber-400">
                    2.
                  </span>
                  <span>
                    Faites défiler et touchez{' '}
                    <strong className="text-white">Sur l’écran d’accueil</strong>.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono-nums font-bold text-amber-400">
                    3.
                  </span>
                  <span>
                    Confirmez en touchant <strong className="text-white">Ajouter</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[48px] rounded-xl bg-amber-400 font-semibold text-sm text-slate-950 hover:bg-amber-300 transition-colors"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
