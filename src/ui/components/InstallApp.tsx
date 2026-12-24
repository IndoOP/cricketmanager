import { useRef, useSyncExternalStore } from 'react';
import { Download, X } from 'lucide-react';

interface InstallRequest extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
}

// Capture the one-shot browser event even when the install button isn't mounted.
const subscribers = new Set<() => void>();
const standalone = window.matchMedia('(display-mode: standalone)');
let installed = standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
let request: InstallRequest | undefined;
function notify() { subscribers.forEach(fn => fn()); }
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  request = event as InstallRequest;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  request = undefined;
  notify();
});
export function InstallApp() {
  const help = useRef<HTMLDialogElement>(null);
  const status = useSyncExternalStore(subscribe, () => installed ? 'installed' : request ? 'ready' : 'help');
  if (status === 'installed') return null;
  async function install() {
    if (!request) return help.current?.showModal();
    const prompt = request;
    request = undefined;
    notify();
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') installed = true;
      notify();
    } catch { help.current?.showModal(); }
  }
  return <>
    <button className="install-action" onClick={install}><Download size={17}/>Install app</button>
    <dialog ref={help} className="install-help" aria-label="Install IPL Manager" onClick={e=>{if(e.target===help.current)help.current.close()}}>
      <div className="flex items-center justify-between">
        <h2 className="font-display text-2xl font-bold">Install IPL Manager</h2>
        <button aria-label="Close" className="tap grid place-items-center" onClick={()=>help.current?.close()}><X size={20}/></button>
      </div>
      {!window.isSecureContext ? <p>Open the game over HTTPS to install it on your phone.</p> :
      /iPhone|iPad|iPod/.test(navigator.userAgent) ? <p>Tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then tap Add.</p> :
      <><p>In Chrome, open the ⋮ menu and choose <b>Add to Home screen</b> or <b>Install app</b>. Confirm Install.</p>
      <p>If the option is missing, check whether the game is already installed or try again after playing for a while.</p></>}
    </dialog>
  </>;
}
