const preference = "careermatchai.snowSound"
let enabled = true
try { enabled = localStorage.getItem(preference) !== "off" } catch { /* Private browsing */ }

let context: AudioContext | undefined
let sample: AudioBuffer | undefined
let lastSound = -1

export function snowSoundEnabled() { return enabled }

export function stopSnowSound() {
  void context?.close().catch(() => {})
  context = undefined
  sample = undefined
  lastSound = -1
}

// A soft scrape followed by small compression crackles. Bake it once per session.
function makeCrunch(audio: AudioContext) {
  const rate = audio.sampleRate
  const buffer = audio.createBuffer(1, Math.ceil(rate * .24), rate)
  const data = buffer.getChannelData(0)
  let low = 0, mid = 0, grit = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    const noise = Math.random() * 2 - 1
    low += .047 * (noise - low)
    mid += .28 * (noise - mid)
    grit *= Math.exp(-700 / rate)
    if (Math.random() < 330 / rate) grit = Math.random()
    const squeeze = Math.exp(-(((t - .052) / .036) ** 2)) + .52 * Math.exp(-(((t - .119) / .042) ** 2))
    data[i] = Math.min(1, t * 100) * squeeze * (.28 * low + .13 * mid + .11 * noise * grit)
  }
  return buffer
}

export function unlockSnowSound() {
  if (!enabled || !window.AudioContext) return
  try {
    context ??= new AudioContext()
    if (context.state === "suspended") void context.resume().catch(() => {})
    sample ??= makeCrunch(context)
  } catch { /* Sound is optional on devices without audio output. */ }
}

export function playSnowSound() {
  if (!enabled) return
  if (!context && navigator.userActivation?.hasBeenActive) unlockSnowSound()
  if (!context || !sample || context.state !== "running" || context.currentTime - lastSound < .17) return
  lastSound = context.currentTime
  const source = context.createBufferSource()
  source.buffer = sample
  source.playbackRate.value = .86 + Math.random() * .29
  source.connect(context.destination)
  source.start()
}

export function setSnowSound(value: boolean) {
  enabled = value
  try { localStorage.setItem(preference, value ? "on" : "off") } catch { /* Keep in memory */ }
  if (!enabled) stopSnowSound()
  else { unlockSnowSound(); playSnowSound() }
}
