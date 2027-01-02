/**
 * Fills in the overlay. Shared by the page for OBS (see overlay.rs) and the preview in the app.
 * `root` is whatever contains the elements: a document or a shadow root.
 */
export function renderOverlay(
  root,
  song,
  thumbnailUrl = `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`,
  gifUrl = song.gif
) {
  const byId = (id) => root.getElementById(id);
  const setText = (id, text) => {
    byId(id).textContent = text;
    byId(id).hidden = !text;
  };

  const requester = song.requestedBy && `Requested by ${song.requestedBy}`;
  setText('title', song.title);
  setText('details', [song.artist, requester].filter(Boolean).join(' · '));
  setText('next', song.next && `Up next: ${song.next}`);

  // Setting the same address again would load the image again.
  const setImage = (id, url) => {
    byId(id).hidden = !url;
    if (url && byId(id).getAttribute('src') !== url) {
      byId(id).src = url;
    }
  };
  setImage('thumbnail', song.showThumbnail ? thumbnailUrl : '');
  setImage('gif', song.gif && gifUrl);
  byId('row').classList.toggle('dancing', song.dancing);

  const { background = '', text = '', accent = '' } = song.colors ?? {};
  const card = byId('card');
  card.style.background = background;
  card.style.color = text;
  card.style.borderLeft = accent && `5px solid ${accent}`;

  // The app only reports when playback changes, so the time since then is added here.
  const { progress } = song;
  byId('progress').hidden = !progress;
  if (progress) {
    const elapsed = progress.playing ? (Date.now() - progress.at) / 1000 : 0;
    const share = Math.min(Math.max((progress.position + elapsed) / progress.duration, 0), 1);
    byId('progress').style.width = `${share * 100}%`;
    byId('progress').style.background = accent;
  }
}
