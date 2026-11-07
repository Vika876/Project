// «Машина» в браузере: видео × хук → mp4 1080×1920, без сервера.
// Декодирование и кодирование — WebCodecs через Mediabunny (MPL-2.0, vendor/).
import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo,
} from '../vendor/mediabunny-1.62.1.min.mjs';

export const W = 1080;
export const H = 1920;

/** Поддерживает ли браузер монтаж (WebCodecs + H.264). */
export async function checkSupport() {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return false;
  try {
    return await canEncodeVideo('avc', { width: W, height: H });
  } catch {
    return false;
  }
}

/** Читает видео: длительность, звук, превью-кадр. */
export async function inspectVideo(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('אין וידאו בקובץ');
    if (!(await track.canDecode())) throw new Error('הדפדפן לא יודע לקרוא את הפורמט הזה (נסו Chrome במחשב)');
    const duration = await input.computeDuration();
    const audio = await input.getPrimaryAudioTrack();
    let thumb = null;
    try {
      const sink = new CanvasSink(track, { width: 180, height: 320, fit: 'cover' });
      const first = await track.getFirstTimestamp();
      const wrapped = await sink.getCanvas(first + Math.min(1, duration / 3));
      if (wrapped) thumb = await toDataUrl(wrapped.canvas);
    } catch {}
    return { duration, hasAudio: Boolean(audio), thumb };
  } finally {
    input.dispose?.();
  }
}

async function toDataUrl(canvas) {
  if (canvas.convertToBlob) {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    return URL.createObjectURL(blob);
  }
  return canvas.toDataURL('image/jpeg', 0.7);
}

/**
 * Монтирует один ролик.
 * @param {File|Blob} file исходное видео
 * @param {ImageBitmap|HTMLCanvasElement} overlay прозрачная картинка 1080×1920 с хуком
 * @param {{clipSeconds:number, audio:boolean, onProgress?:(p:number)=>void, signal?:AbortSignal}} opts
 */
export async function renderReel(file, overlay, opts) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  try {
    const start = await input.getFirstTimestamp();
    const duration = await input.computeDuration();
    const end = Math.min(duration, start + opts.clipSeconds);
    const conversion = await Conversion.init({
      input,
      output,
      video: {
        width: W,
        height: H,
        fit: 'cover',
        frameRate: 30,
        codec: 'avc',
        quality: QUALITY_HIGH,
        forceTranscode: true,
        processedWidth: W,
        processedHeight: H,
        process: (sample) => {
          sample.draw(ctx, 0, 0, W, H);
          ctx.drawImage(overlay, 0, 0, W, H);
          return canvas;
        },
      },
      audio: opts.audio ? {} : { discard: true },
      trim: { start, end },
    });
    if (!conversion.isValid) throw new Error('לא ניתן לערוך את הסרטון הזה בדפדפן');
    const hasAudio = conversion.utilizedTracks.some((t) => t.type === 'audio');
    if (opts.onProgress) conversion.onProgress = opts.onProgress;
    const abort = () => conversion.cancel();
    opts.signal?.addEventListener('abort', abort, { once: true });
    await conversion.execute();
    opts.signal?.removeEventListener('abort', abort);
    const buffer = output.target.buffer;
    return { blob: new Blob([buffer], { type: 'video/mp4' }), bytes: new Uint8Array(buffer), hasAudio };
  } finally {
    input.dispose?.();
  }
}

/** Очередь: выполняет задачи параллельно (по `concurrency` штук). */
export async function runQueue(tasks, concurrency, worker) {
  let next = 0;
  const lanes = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (next < tasks.length) {
      const i = next++;
      await worker(tasks[i], i);
    }
  });
  await Promise.all(lanes);
}
