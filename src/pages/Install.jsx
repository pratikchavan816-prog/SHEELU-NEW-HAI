import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import { useBi, Notice } from '../components/ui.jsx';

/**
 * Install / QR page. The QR image is generated on the server from the real
 * public URL of this deployment (GET /api/qr), so scanning it always opens the
 * live site — no third-party QR service and no hard-coded domain.
 */
export default function Install() {
  const bi = useBi();
  const { config } = useApp();
  const [qr, setQr] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/qr', { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`QR service returned ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setQr(data.dataUrl || '');
        setLiveUrl(data.url || '');
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onPrompt = (event) => {
      event.preventDefault();
      setPrompt(event);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!prompt) return;
    prompt.prompt();
    try {
      await prompt.userChoice;
    } finally {
      setPrompt(null);
    }
  }

  return (
    <div className="container section">
      <header className="page-head">
        <p className="eyebrow">{bi('Android & QR', 'एंड्रॉइड और QR')}</p>
        <h1>{bi('Install SHEELU NEW HAIR', 'SHEELU NEW HAIR इंस्टॉल करें')}</h1>
        <p className="lead">
          {bi(
            'Scan the code to open the live website, then add it to your Android home screen.',
            'लाइव वेबसाइट खोलने के लिए कोड स्कैन करें, फिर इसे अपनी एंड्रॉइड होम स्क्रीन पर जोड़ें।'
          )}
        </p>
      </header>

      {error && <Notice tone="warn">{bi('QR image could not be generated', 'QR चित्र नहीं बन सका')}: {error}</Notice>}

      <div className="info-grid">
        <div className="panel center">
          {qr ? (
            <img src={qr} alt={bi('QR code for the live website', 'लाइव वेबसाइट का QR कोड')} width="240" height="240" className="qr-image" />
          ) : (
            <p className="muted">{bi('Generating QR code…', 'QR कोड बन रहा है…')}</p>
          )}
          {liveUrl ? <p className="code">{liveUrl}</p> : null}
          <p className="help">
            {bi(
              'This QR is generated from the address you are viewing right now.',
              'यह QR उसी पते से बनाया गया है जो आप अभी देख रहे हैं।'
            )}
          </p>
        </div>

        <div className="panel">
          <h3 className="mt-0">{bi('Android installation', 'एंड्रॉइड इंस्टॉलेशन')}</h3>
          <ol className="steps-list">
            <li>{bi('Open this website in Chrome on your Android phone.', 'अपने एंड्रॉइड फ़ोन के Chrome में यह वेबसाइट खोलें।')}</li>
            <li>{bi('Tap the ⋮ menu in the top-right corner.', 'ऊपर-दाएँ कोने में ⋮ मेन्यू दबाएँ।')}</li>
            <li>{bi('Choose “Add to Home screen” / “Install app”.', '“होम स्क्रीन पर जोड़ें” / “ऐप इंस्टॉल करें” चुनें।')}</li>
            <li>{bi('Confirm — the salon icon appears with your other apps.', 'पुष्टि करें — सैलून आइकन आपके ऐप्स में दिखेगा।')}</li>
          </ol>
          {prompt ? (
            <button className="btn btn-gold" type="button" onClick={handleInstall}>
              {bi('Install app now', 'अभी ऐप इंस्टॉल करें')}
            </button>
          ) : (
            <p className="help">
              {installed
                ? bi('App installed. Open it from your home screen.', 'ऐप इंस्टॉल हो गया। होम स्क्रीन से खोलें।')
                : bi(
                    'The install button appears automatically when your browser supports it.',
                    'जब आपका ब्राउज़र सपोर्ट करेगा तो इंस्टॉल बटन स्वतः दिखेगा।'
                  )}
            </p>
          )}
          <p className="help">
            {bi(
              'A Play Store release needs a separate Android build and Google review; this website is a working installable PWA, not a Play Store listing.',
              'Play Store रिलीज़ के लिए अलग एंड्रॉइड बिल्ड और Google समीक्षा आवश्यक है; यह वेबसाइट एक इंस्टॉल-योग्य PWA है, Play Store लिस्टिंग नहीं।'
            )}
          </p>
        </div>
      </div>

      <div className="panel mt-3">
        <h3 className="mt-0">{bi('Works offline', 'ऑफ़लाइन भी काम करता है')}</h3>
        <p className="muted">
          {bi(
            'Pages you already visited stay available without a network connection; bookings always need the internet so nothing is ever saved only on your phone.',
            'जो पेज आप पहले खोल चुके हैं वे बिना इंटरनेट भी दिखेंगे; बुकिंग के लिए इंटरनेट आवश्यक है ताकि कुछ भी केवल फ़ोन में न रहे।'
          )}
        </p>
        <div className="btn-row">
          <Link className="btn btn-outline btn-sm" to="/book">{bi('Book an appointment', 'अपॉइंटमेंट बुक करें')}</Link>
          {config?.salonWhatsAppNumber ? (
            <a
              className="btn btn-wa btn-sm"
              href={`https://wa.me/${config.salonWhatsAppNumber}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
