//! Turns drum hits and other sudden sounds into a level that jumps up and falls back evenly.
//!
//! The loudness of the bass alone does not work: a bass line hides the drums in it.

use super::SAMPLE_RATE;
use std::f64::consts::TAU;

const LEVELS_PER_SECOND: f64 = 200.0 / 3.0;
const SAMPLES_PER_LEVEL: u32 = (SAMPLE_RATE as f64 / LEVELS_PER_SECOND) as u32;
/// Frequency and weight. A kick drum is mostly low, but its click is higher.
const BANDS: [(f64, f64); 6] = [
    (50.0, 1.0),
    (100.0, 1.0),
    (200.0, 1.0),
    (400.0, 0.7),
    (2000.0, 0.7),
    (6000.0, 0.7),
];
/// In decibels. Also the loudness at which listening starts.
const SILENCE: f64 = -90.0;

// The values below apply to each level. They were chosen with generated songs whose hits are
// known, and checked with a real one.
/// How fast the usual loudness of a band follows its current loudness.
const USUAL_FOLLOWS: f64 = 0.3;
const IGNORED_RISE: f64 = 1.0;
const MAX_RISE: f64 = 15.0;
const AVERAGE_FOLLOWS: f64 = 0.01;
/// Keeps small changes in a song without drums from looking like hits.
const MIN_STRONGEST: f64 = 6.0;
const STRONGEST_FALLS: f64 = 0.995;
/// As a share of the strongest recent hit.
const MIN_HIT: f64 = 0.15;
/// Below 1, so that weaker hits are visible as well.
const HIT_EXPONENT: f64 = 0.6;
const LEVEL_FALLS: f64 = 0.85;

pub struct Hits {
    bands: [Band; BANDS.len()],
    samples: u32,
    loudest: f64,
    average: f64,
    strongest: f64,
    level: f64,
}

impl Hits {
    pub fn new() -> Self {
        Self {
            bands: BANDS.map(|(frequency, weight)| Band::new(frequency, weight)),
            samples: 0,
            loudest: SILENCE,
            average: 0.0,
            strongest: MIN_STRONGEST,
            level: 0.0,
        }
    }

    /// Returns a level from 0 to 1, `LEVELS_PER_SECOND` times a second.
    pub fn push(&mut self, sample: f64) -> Option<f64> {
        for band in &mut self.bands {
            band.push(sample);
        }
        self.samples += 1;
        if self.samples < SAMPLES_PER_LEVEL {
            return None;
        }
        self.samples = 0;

        let (mut rise, mut loudness) = (0.0, f64::MIN);
        for band in &mut self.bands {
            let (band_rise, band_loudness) = band.finish();
            rise += band_rise;
            loudness = loudness.max(band_loudness);
        }

        // Fades out between 20 and 30 dB below the loudest recent sound.
        self.loudest = loudness.max(self.loudest - 0.02);
        let audible = ((loudness - self.loudest + 30.0) / 10.0).clamp(0.0, 1.0);
        let hit = (rise * audible - self.average).max(0.0);
        self.average += (rise - self.average) * AVERAGE_FOLLOWS;

        // Relative to recent hits, so the volume of the player does not matter.
        self.strongest = hit.max(self.strongest * STRONGEST_FALLS).max(MIN_STRONGEST);
        let hit = hit / self.strongest;
        let jump = if hit > MIN_HIT {
            hit.powf(HIT_EXPONENT)
        } else {
            0.0
        };
        self.level = jump.max(self.level * LEVEL_FALLS);
        Some(self.level)
    }
}

/// A band-pass filter that measures how much louder its band suddenly gets.
struct Band {
    weight: f64,
    gain: f64,
    feedback: [f64; 2],
    state: [f64; 2],
    energy: f64,
    usual: f64,
}

impl Band {
    fn new(frequency: f64, weight: f64) -> Self {
        let angle = TAU * frequency / SAMPLE_RATE as f64;
        // About one octave wide.
        let width = angle.sin() / 2.8;
        Self {
            weight,
            gain: width / (1.0 + width),
            feedback: [
                -2.0 * angle.cos() / (1.0 + width),
                (1.0 - width) / (1.0 + width),
            ],
            state: [0.0; 2],
            energy: 0.0,
            usual: SILENCE,
        }
    }

    fn push(&mut self, sample: f64) {
        let input = self.gain * sample;
        let output = input + self.state[0];
        self.state[0] = self.state[1] - self.feedback[0] * output;
        self.state[1] = -input - self.feedback[1] * output;
        self.energy += output * output;
    }

    /// Returns the weighted rise and the loudness, in decibels.
    fn finish(&mut self) -> (f64, f64) {
        let loudness = 10.0 * (self.energy / SAMPLES_PER_LEVEL as f64).max(1e-12).log10();
        self.energy = 0.0;
        let rise = (loudness - self.usual - IGNORED_RISE).clamp(0.0, MAX_RISE);
        self.usual = loudness.min(self.usual + (loudness - self.usual) * USUAL_FOLLOWS);
        (self.weight * rise, loudness)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BEAT: f64 = 0.5;

    /// Levels of ten seconds of kick drums, with a constant bass below them.
    fn levels(volume: f64, bass: f64) -> Vec<f64> {
        let mut hits = Hits::new();
        (0..10 * SAMPLE_RATE)
            .filter_map(|i| {
                let time = i as f64 / SAMPLE_RATE as f64;
                let since_beat = time % BEAT;
                // The pitch of a kick drum falls from 150 to 50 Hz.
                let phase = 50.0 * since_beat + 2.5 * (1.0 - (-40.0 * since_beat).exp());
                let kick = 0.6 * (-14.0 * since_beat).exp() * (TAU * phase).sin();
                hits.push(volume * (kick + bass * (TAU * 55.0 * time).sin()))
            })
            .collect()
    }

    #[test]
    fn jumps_on_every_beat_and_falls_back() {
        for (volume, bass) in [(1.0, 0.0), (0.03, 0.0), (1.0, 0.28), (0.03, 0.28)] {
            let levels = levels(volume, bass);
            for beat in 6..19 {
                let start = (beat as f64 * BEAT * LEVELS_PER_SECOND) as usize;
                let jump = levels[start..start + 7].iter().copied().fold(0.0, f64::max);
                let rest = levels[start + 22..start + 31]
                    .iter()
                    .copied()
                    .fold(0.0, f64::max);
                assert!(jump > 0.5, "beat {beat} with bass {bass}: {jump}");
                assert!(rest < 0.3, "after beat {beat} with bass {bass}: {rest}");
            }
        }
    }

    #[test]
    fn stays_down_without_hits() {
        let mut hits = Hits::new();
        let levels = (0..5 * SAMPLE_RATE)
            .filter_map(|i| hits.push(0.3 * (TAU * 55.0 * i as f64 / SAMPLE_RATE as f64).sin()));
        // The start of the tone is a hit.
        assert!(levels.skip(66).all(|level| level < 0.1));

        let mut hits = Hits::new();
        assert!((0..SAMPLE_RATE)
            .filter_map(|_| hits.push(0.0))
            .all(|level| level == 0.0));
    }
}
