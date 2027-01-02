//! Finds the tempo in mono samples.

use super::SAMPLE_RATE;

const ONSETS_PER_SECOND: usize = 200;
/// Shorter samples gave wrong results with real songs.
const TEMPO_SECONDS: usize = 20;
const MAX_TEMPO_SECONDS: usize = 40;
/// Between what real songs reach (from about 0.1) and what wrong results reached (0.05).
const MIN_BEAT_STRENGTH: f64 = 0.08;

#[derive(Default)]
pub struct TempoFinder {
    low: f64,
    low_mid: f64,
    onset_samples: u32,
    onset_energy: [f64; 3],
    previous_bands: [f64; 3],
    /// How much louder each moment is than the one before.
    onsets: Vec<f64>,
    onsets_until_tempo: usize,
}

impl TempoFinder {
    pub fn new() -> Self {
        Self {
            onsets_until_tempo: TEMPO_SECONDS * ONSETS_PER_SECOND,
            ..Default::default()
        }
    }

    pub fn push(&mut self, sample: f64) {
        // Splits the sound at about 150 Hz and 2 kHz.
        self.low += 0.0195 * (sample - self.low);
        self.low_mid += 0.23 * (sample - self.low_mid);
        let bands = [self.low, self.low_mid - self.low, sample - self.low_mid];
        for (energy, band) in self.onset_energy.iter_mut().zip(bands) {
            *energy += band * band;
        }
        self.onset_samples += 1;
        if self.onset_samples == SAMPLE_RATE / ONSETS_PER_SECOND as u32 {
            self.finish_onset();
        }
    }

    fn finish_onset(&mut self) {
        let mut onset = 0.0;
        for (energy, previous) in self.onset_energy.iter_mut().zip(&mut self.previous_bands) {
            let band = (1e-7 + *energy / self.onset_samples as f64).ln();
            onset += (band - *previous).max(0.0);
            *previous = band;
            *energy = 0.0;
        }
        self.onset_samples = 0;
        self.onsets.push(onset);
        self.onsets_until_tempo = self.onsets_until_tempo.saturating_sub(1);
    }

    /// Returns the beats per minute once the beat is clear. Looks again every `TEMPO_SECONDS`.
    pub fn tempo(&mut self) -> Option<f64> {
        if self.onsets_until_tempo > 0 {
            return None;
        }
        self.onsets_until_tempo = TEMPO_SECONDS * ONSETS_PER_SECOND;
        let unused = self
            .onsets
            .len()
            .saturating_sub(MAX_TEMPO_SECONDS * ONSETS_PER_SECOND);
        self.onsets.drain(..unused);
        find_tempo(&self.onsets)
    }
}

/// Finds the distance at which the onsets repeat best.
fn find_tempo(onsets: &[f64]) -> Option<f64> {
    let average = |values: &[f64]| values.iter().sum::<f64>() / values.len() as f64;
    let around = |values: &[f64], index: usize, distance: usize| {
        let end = (index + distance + 1).min(values.len());
        average(&values[index.saturating_sub(distance)..end])
    };

    let peaks: Vec<f64> = (0..onsets.len())
        .map(|i| (onsets[i] - around(onsets, i, ONSETS_PER_SECOND / 2)).max(0.0))
        .collect();
    let smooth: Vec<f64> = (0..peaks.len()).map(|i| around(&peaks, i, 2)).collect();
    let mean = average(&smooth);
    let centered: Vec<f64> = smooth.iter().map(|value| value - mean).collect();

    // Four beats at the slowest tempo, 60 BPM.
    let repeats: Vec<f64> = (0..=4 * ONSETS_PER_SECOND + 1)
        .map(|lag| {
            let pairs = centered.iter().zip(&centered[lag..]);
            pairs.map(|(a, b)| a * b).sum::<f64>() / (centered.len() - lag) as f64
        })
        .collect();
    if repeats[0] <= 0.0 {
        return None;
    }
    let repeat_at = |lag: f64| {
        let index = lag as usize;
        let share = lag - index as f64;
        (repeats[index] * (1.0 - share) + repeats[index + 1] * share) / repeats[0]
    };

    let strength = |bpm: f64| {
        let beat = 60.0 * ONSETS_PER_SECOND as f64 / bpm;
        (repeat_at(beat) + 0.5 * repeat_at(2.0 * beat) + 0.25 * repeat_at(4.0 * beat)) / 1.75
    };
    // Half and double the tempo repeat as well. Most songs are closer to 120 BPM.
    let preference = |bpm: f64| (-0.5 * ((bpm / 120.0).log2() / 0.9).powi(2)).exp();
    (120..=400)
        .map(|half_bpm| half_bpm as f64 / 2.0)
        .max_by(|a, b| (strength(*a) * preference(*a)).total_cmp(&(strength(*b) * preference(*b))))
        .filter(|bpm| strength(*bpm) >= MIN_BEAT_STRENGTH)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(state: &mut u32) -> f64 {
        *state ^= *state << 13;
        *state ^= *state >> 17;
        *state ^= *state << 5;
        *state as f64 / u32::MAX as f64 - 0.5
    }

    fn analyze(seconds: u32, mut sample: impl FnMut(f64) -> f64) -> Option<f64> {
        let mut tempo_finder = TempoFinder::new();
        for i in 0..seconds * SAMPLE_RATE {
            tempo_finder.push(sample(i as f64));
        }
        tempo_finder.tempo()
    }

    /// A bass drum on every beat, with a quiet hiss.
    fn drum(bpm: f64) -> impl FnMut(f64) -> f64 {
        let mut state = 1;
        move |i| {
            let since_beat = i % (SAMPLE_RATE as f64 * 60.0 / bpm);
            let kick = (-since_beat / 4000.0).exp() * (since_beat * 0.0079).sin();
            0.5 * kick + 0.02 * noise(&mut state)
        }
    }

    #[test]
    fn finds_the_tempo() {
        for bpm in [75.0, 90.0, 128.0] {
            assert_eq!(analyze(20, drum(bpm)), Some(bpm));
        }
    }

    #[test]
    fn needs_enough_sound_for_a_tempo() {
        assert_eq!(analyze(19, drum(90.0)), None);
    }

    #[test]
    fn finds_no_tempo_without_a_beat() {
        let mut state = 1;
        assert_eq!(analyze(20, |_| noise(&mut state)), None);
        assert_eq!(analyze(20, |_| 0.0), None);
    }
}
