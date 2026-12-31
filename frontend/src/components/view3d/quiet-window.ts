/**
 * The small window of a camera plays without sound. On an iPhone or iPad a page that so much as receives sound can take the audio away
 * from another app, for example from a call. So the stream's sound is taken out, and the page is told to mix with what else is playing.
 */

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

/** While a window is open the page only ever mixes with other apps' sound; returns the way back. */
export function mixWithOthers(nav: AudioSessionNavigator = navigator): () => void {
  const session = nav.audioSession;
  if (!session || session.type !== "auto") return () => {};
  session.type = "ambient";
  return () => {
    if (session.type === "ambient") session.type = "auto";
  };
}

/** Home Assistant's players say when their stream has started (`streams`): its sound goes, the picture stays. */
export function silenceStream(e: Event): void {
  for (const node of e.composedPath()) {
    const video = node instanceof HTMLElement ? node.shadowRoot?.querySelector("video") : null;
    if (!video) continue;
    video.muted = true;
    const stream = video.srcObject as MediaStream | null;
    for (const track of stream?.getAudioTracks?.() ?? []) stream!.removeTrack(track);
  }
}
