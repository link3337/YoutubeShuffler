//! Changes how fast a GIF plays. Browsers cannot do this, and OBS does not let the overlay read
//! the frames.

/// Browsers play shorter delays, in hundredths of a second, as `SLOW_DELAY`.
const MIN_DELAY: u32 = 2;
const SLOW_DELAY: u32 = 10;

/// Returns a copy that plays `speed` times as fast, or nothing if the file is damaged.
pub fn with_speed(gif: &[u8], speed: f64) -> Option<Vec<u8>> {
    let mut output = gif.to_vec();
    let mut position = 13 + color_table_size(*gif.get(10)?);
    let (mut original_time, mut time) = (0, 0);
    loop {
        match *gif.get(position)? {
            // Graphic control extension: holds the delay of the next frame.
            0x21 if *gif.get(position + 1)? == 0xF9 => {
                let delay = gif.get(position + 4..position + 6)?;
                let delay = u16::from_le_bytes([delay[0], delay[1]]) as u32;
                original_time += if delay < MIN_DELAY { SLOW_DELAY } else { delay };
                // From the total, so that rounding does not add up.
                let target = (original_time as f64 / speed).round() as u32;
                let delay = target
                    .saturating_sub(time)
                    .clamp(MIN_DELAY, u16::MAX as u32);
                time += delay;
                output[position + 4..position + 6].copy_from_slice(&(delay as u16).to_le_bytes());
                position = skip_blocks(gif, position + 2)?;
            }
            0x21 => position = skip_blocks(gif, position + 2)?,
            0x2C => {
                let colors = color_table_size(*gif.get(position + 9)?);
                position = skip_blocks(gif, position + 11 + colors)?;
            }
            0x3B => return Some(output),
            _ => return None,
        }
    }
}

fn color_table_size(flags: u8) -> usize {
    if flags & 0x80 == 0 {
        0
    } else {
        3 << ((flags & 7) + 1)
    }
}

/// Returns the position after a list of blocks, which ends with an empty one.
fn skip_blocks(gif: &[u8], mut position: usize) -> Option<usize> {
    loop {
        let size = *gif.get(position)? as usize;
        position += 1 + size;
        if size == 0 {
            return Some(position);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gif(delays: &[u8]) -> Vec<u8> {
        let mut gif = b"GIF89a\x01\x00\x01\x00\x80\x00\x00".to_vec();
        gif.extend([0; 6]);
        gif.extend(b"\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00");
        for delay in delays {
            gif.extend([0x21, 0xF9, 4, 0, *delay, 0, 0, 0]);
            gif.extend([0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0]);
        }
        gif.push(0x3B);
        gif
    }

    #[test]
    fn changes_only_the_delays() {
        assert_eq!(with_speed(&gif(&[10, 10]), 0.5), Some(gif(&[20, 20])));
        assert_eq!(with_speed(&gif(&[10, 10]), 2.0), Some(gif(&[5, 5])));
        assert_eq!(
            with_speed(&gif(&[3, 3, 3, 3]), 1.2),
            Some(gif(&[3, 2, 3, 2]))
        );
    }

    #[test]
    fn respects_how_browsers_treat_short_delays() {
        assert_eq!(with_speed(&gif(&[0, 3]), 2.0), Some(gif(&[5, 2])));
    }

    #[test]
    fn rejects_damaged_files() {
        let whole = gif(&[10]);
        for length in 0..whole.len() {
            assert_eq!(with_speed(&whole[..length], 2.0), None);
        }
    }
}
