//! Captures what one process and its children play. Needs Windows 10 version 2004.

use std::mem::{size_of, ManuallyDrop};
use std::sync::mpsc;
use std::time::Duration;
use windows::core::{implement, IUnknown, Interface, Ref, Result, HRESULT};
use windows::Win32::Foundation::E_FAIL;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{
    CoInitializeEx, IAgileObject, IAgileObject_Impl, BLOB, COINIT_MULTITHREADED,
};
use windows::Win32::System::Variant::VT_BLOB;

const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const CHANNELS: u16 = 2;
const FRAME_BYTES: u16 = CHANNELS * size_of::<f32>() as u16;
/// In units of 100 ns.
const BUFFER_DURATION: i64 = 10_000_000;

#[implement(IActivateAudioInterfaceCompletionHandler, IAgileObject)]
struct Activated(mpsc::Sender<()>);

impl IActivateAudioInterfaceCompletionHandler_Impl for Activated_Impl {
    fn ActivateCompleted(&self, _: Ref<IActivateAudioInterfaceAsyncOperation>) -> Result<()> {
        let _ = self.0.send(());
        Ok(())
    }
}
impl IAgileObject_Impl for Activated_Impl {}

/// Passes mono samples to `on_samples`, about every 10 ms, until it returns false.
pub fn listen(process_id: u32, mut on_samples: impl FnMut(&[f64]) -> bool) -> Result<()> {
    let client = activate(process_id)?;
    let format = WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_IEEE_FLOAT,
        nChannels: CHANNELS,
        nSamplesPerSec: super::SAMPLE_RATE,
        nAvgBytesPerSec: super::SAMPLE_RATE * FRAME_BYTES as u32,
        nBlockAlign: FRAME_BYTES,
        wBitsPerSample: 32,
        cbSize: 0,
    };

    // SAFETY: `format` outlives the call that reads it.
    let capture: IAudioCaptureClient = unsafe {
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK,
            BUFFER_DURATION,
            0,
            &format,
            None,
        )?;
        let capture = client.GetService()?;
        client.Start()?;
        capture
    };

    let mut samples = Vec::new();
    loop {
        std::thread::sleep(Duration::from_millis(10));
        samples.clear();
        // SAFETY: the buffer holds `frames` frames in `format` until it is released.
        unsafe {
            while capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                    samples.resize(samples.len() + frames as usize, 0.0);
                } else {
                    let values = std::slice::from_raw_parts(
                        data as *const f32,
                        frames as usize * CHANNELS as usize,
                    );
                    samples.extend(
                        values
                            .chunks_exact(CHANNELS as usize)
                            .map(|frame| (frame[0] as f64 + frame[1] as f64) / 2.0),
                    );
                }
                capture.ReleaseBuffer(frames)?;
            }
        }
        if !on_samples(&samples) {
            // SAFETY: the client was started above.
            return unsafe { client.Stop() };
        }
    }
}

fn activate(process_id: u32) -> Result<IAudioClient> {
    let mut params = AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        ..Default::default()
    };
    params.Anonymous.ProcessLoopbackParams = AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
        TargetProcessId: process_id,
        ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
    };

    let (sender, activated) = mpsc::channel();
    let handler: IActivateAudioInterfaceCompletionHandler = Activated(sender).into();
    // SAFETY: `params` and `variant` live until the function returns, and `variant` is not
    // dropped because it does not own the memory it points to.
    unsafe {
        // Fails harmlessly when the thread is already initialized.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);

        let mut variant = ManuallyDrop::new(PROPVARIANT::default());
        let inner = &mut *variant.Anonymous.Anonymous;
        inner.vt = VT_BLOB;
        inner.Anonymous.blob = BLOB {
            cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
            pBlobData: &mut params as *mut _ as *mut u8,
        };

        let operation = ActivateAudioInterfaceAsync(
            VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            &IAudioClient::IID,
            Some(&*variant as *const _),
            &handler,
        )?;
        activated
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| E_FAIL)?;

        let (mut result, mut client) = (HRESULT(0), None::<IUnknown>);
        operation.GetActivateResult(&mut result, &mut client)?;
        result.ok()?;
        client.ok_or(E_FAIL)?.cast()
    }
}
