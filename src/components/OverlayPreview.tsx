import { useEffect, useRef } from 'react';
import overlayPage from '../../src-tauri/overlay/overlay.html?raw';
import { renderOverlay, type OverlaySong } from '../../src-tauri/overlay/render.js';
import './OverlayPreview.css';

// The styles and elements of the real page, without its script.
const MARKUP = overlayPage.slice(overlayPage.indexOf('<style>'), overlayPage.indexOf('<script>'));

// The app does not load images from YouTube.
const THUMBNAIL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#777"/><path d="M6.5 2.5v4l3.5-2z" fill="#fff"/></svg>'
)}`;

export function OverlayPreview({ song, gifUrl }: { song: OverlaySong; gifUrl: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    let root = host.shadowRoot;
    if (!root) {
      root = host.attachShadow({ mode: 'open' });
      root.innerHTML = MARKUP;
      root.getElementById('card')?.classList.add('visible');
    }

    const render = () => renderOverlay(root, song, THUMBNAIL, gifUrl);
    render();
    if (!song.progress?.playing) {
      return;
    }
    const timer = setInterval(render, 1000);
    return () => clearInterval(timer);
  }, [gifUrl, song]);

  return (
    <div className="overlay-preview">
      <div ref={hostRef} role="img" aria-label={`Overlay preview: ${song.title}`} />
    </div>
  );
}
