/** How loud a recording is along its length, for its waveform, and how long it runs. */

export interface AudioShape {
  /** 0 to 1, evenly along the recording. */
  peaks: number[]
  /** Seconds: a recording a browser made often doesn't say in its file. */
  duration: number
}

export const barCount = 32
/** Decoding holds the whole recording in memory, so a long one keeps a plain track. */
const decodeLimit = 12 * 1024 * 1024
const shapes = new WeakMap<Blob, Promise<AudioShape | null>>()

/** `samples` as `bars` heights, the loudest of them 1. */
export function peaksOf(samples: Float32Array, bars = barCount): number[] {
  const size = samples.length / bars
  const loud = Array.from({ length: bars }, (_, bar) => {
    const end = Math.min(samples.length, Math.floor((bar + 1) * size))
    let sum = 0
    let count = 0
    // Every sample isn't needed for a bar 3px wide.
    for (let index = Math.floor(bar * size); index < end; index += 8) {
      sum += samples[index] ** 2
      count++
    }
    return count ? Math.sqrt(sum / count) : 0
  })
  const most = Math.max(...loud)
  return most > 0 ? loud.map((level) => level / most) : loud
}

/** The recording's shape; `null` where this browser can't read it, or it's too long to. */
export function audioShape(blob: Blob): Promise<AudioShape | null> {
  let shape = shapes.get(blob)
  if (!shape) {
    shape = readShape(blob).catch(() => null)
    shapes.set(blob, shape)
  }
  return shape
}

async function readShape(blob: Blob): Promise<AudioShape | null> {
  if (blob.size > decodeLimit || typeof OfflineAudioContext === 'undefined') return null
  const audio = await new OfflineAudioContext(1, 1, 22_050).decodeAudioData(await blob.arrayBuffer())
  return { peaks: peaksOf(audio.getChannelData(0)), duration: audio.duration }
}
