"""Synthesise the film's soundtrack: a low drone, the craft's hum falling with its descent,
a soft thump and chime at touchdown, then a calm chord that fades out.
    python3 tools/make-score.py            -> video/assets/score.wav (48 kHz stereo, 22 s)
"""
import wave
import numpy as np

SR, D = 48000, 15.0
N = int(SR * D)
t = np.arange(N) / SR
rng = np.random.default_rng(7)


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def env(t0, t1, attack, release):
    """1 between t0 and t1, with smooth attack and release."""
    return smooth((t - t0) / attack) * (1 - smooth((t - (t1 - release)) / release))


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


TOUCH = 6.8           # film time of touchdown (scene time 6.0 in the overhead shot)
tau = t - TOUCH
after = (tau >= 0).astype(float)

# --- bed: two slightly detuned low tones and a fifth, slow swell ------------------------------
bed = (0.50 * np.sin(2 * np.pi * 73.42 * t) + 0.34 * np.sin(2 * np.pi * 73.85 * t + 0.4)
       + 0.26 * np.sin(2 * np.pi * 110.0 * t) + 0.10 * np.sin(2 * np.pi * 146.83 * t + 0.6 * np.sin(2 * np.pi * 0.09 * t)))
bed *= env(0, D, 2.5, 4.5) * 0.20

# --- air: band-limited noise, like wind in the canopy ------------------------------------------
air = lowpass(rng.standard_normal(N), 700.0) - lowpass(rng.standard_normal(N), 180.0)
air *= (0.6 + 0.4 * np.sin(2 * np.pi * 0.07 * t + 1.0)) * env(0, D, 2.0, 4.0) * 0.06

# --- the craft: a hum that sinks in pitch with the descent and settles into a quieter idle ----
glide = smooth(t / TOUCH)
f = 196.0 * (1.0 - 0.45 * glide)
phase = 2 * np.pi * np.cumsum(f) / SR
hum = np.sin(phase) + 0.38 * np.sin(2 * phase + 0.3) + 0.16 * np.sin(3 * phase)
hum *= 0.72 + 0.28 * np.sin(2 * np.pi * 5.3 * t)
level = 0.035 + 0.085 * smooth(t / 7.2) - 0.085 * smooth((t - TOUCH) / 3.5)
hum *= level * env(0, D, 1.5, 4.5)

# --- touchdown: a soft low thump and a small bell ----------------------------------------------
sweep = 2 * np.pi * (36.0 * tau + 34.0 * (1 - np.exp(-np.maximum(tau, 0) * 9.0)) / 9.0)
thump = np.sin(sweep) * np.exp(-np.maximum(tau, 0) * 3.0) * after * 0.42
chime = np.zeros(N)
for f0, amp, decay in ((587.33, 0.085, 1.5), (880.0, 0.055, 1.25), (1479.98, 0.030, 0.95), (1760.0, 0.016, 0.8)):
    chime += amp * np.sin(2 * np.pi * f0 * tau) * np.exp(-np.maximum(tau, 0) * decay) * after
chime *= smooth(tau / 0.012)

# --- after: a calm open chord (D, A, F#, E) that blooms and fades --------------------------------
pad = np.zeros(N)
for f0, amp, lfo, ph in ((146.83, 0.30, 0.05, 0.0), (220.0, 0.24, 0.07, 1.3), (369.99, 0.17, 0.06, 2.1), (440.0, 0.10, 0.08, 0.7), (659.25, 0.07, 0.05, 2.9)):
    pad += amp * np.sin(2 * np.pi * f0 * t + ph) * (0.75 + 0.25 * np.sin(2 * np.pi * lfo * t + ph))
pad *= env(TOUCH + 0.6, D, 4.5, 6.0) * 0.16

mono = bed + air + hum + thump + chime + pad
# gentle stereo: the bed and pad breathe on different sides, the rest stays centred
left = mono + 0.05 * np.sin(2 * np.pi * 220.6 * t) * env(TOUCH + 0.6, D, 4.5, 6.0)
right = mono + 0.05 * np.sin(2 * np.pi * 219.5 * t + 1.0) * env(TOUCH + 0.6, D, 4.5, 6.0)
stereo = np.stack([left, right], axis=1)
stereo *= 0.5 / np.max(np.abs(stereo))                      # peak at -6 dBFS before mastering
fade = smooth(t / 0.4) * (1 - smooth((t - (D - 1.6)) / 1.6))
stereo *= fade[:, None]
pcm = np.int16(np.clip(stereo, -1, 1) * 32767)
with wave.open('video/assets/score.wav', 'wb') as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(SR)
    out.writeframes(pcm.tobytes())
print('video/assets/score.wav', N / SR, 's  peak', round(float(np.max(np.abs(stereo))), 3), ' rms', round(float(np.sqrt(np.mean(stereo ** 2))), 4))
