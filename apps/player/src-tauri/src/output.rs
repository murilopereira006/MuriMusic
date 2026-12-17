//! Real audio output: rodio on its own thread (the OS stream handle is not `Send`).
//! Sources are a local file path or an http(s) URL. Remote files are fetched completely into memory
//! before decoding (bounded by `MAX_REMOTE_BYTES`), so this is not progressive streaming.
//! Formats: MP3 (minimp3), FLAC, Ogg Vorbis, WAV. AAC/Opus need a decoder with a permissive license and are not included.

use crate::engine::{AudioOutput, OutputEvent};
use rodio::{Decoder, OutputStream, Sink, Source};
use std::io::{Cursor, Read};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

const MAX_REMOTE_BYTES: u64 = 512 * 1024 * 1024;
const TICK: Duration = Duration::from_millis(250);
const REMOTE_TIMEOUT: Duration = Duration::from_secs(30);

enum Command {
    Load {
        generation: u64,
        source: String,
        position_ms: u64,
        play: bool,
    },
    Fetched {
        generation: u64,
        bytes: Result<Vec<u8>, String>,
    },
    Play,
    Pause,
    Seek(u64),
    Volume(u8),
    Stop,
    Shutdown,
}

pub struct RodioOutput {
    tx: Sender<Command>,
    generation: u64,
    thread: Option<JoinHandle<()>>,
}

/// Reads a local file or downloads an http(s) URL. Never logs the URL: it may carry credentials.
pub fn fetch_source(source: &str) -> Result<Vec<u8>, String> {
    if source.starts_with("http://") || source.starts_with("https://") {
        let tls = native_tls::TlsConnector::new().map_err(|_| "tls".to_owned())?;
        let agent = ureq::AgentBuilder::new()
            .tls_connector(std::sync::Arc::new(tls))
            .timeout_connect(REMOTE_TIMEOUT)
            .timeout_read(REMOTE_TIMEOUT)
            .build();
        let response = agent.get(source).call().map_err(|e| match e {
            ureq::Error::Status(code, _) => format!("http {code}"),
            ureq::Error::Transport(_) => "network".to_owned(),
        })?;
        let mut bytes = Vec::new();
        response
            .into_reader()
            .take(MAX_REMOTE_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "network".to_owned())?;
        if bytes.len() as u64 > MAX_REMOTE_BYTES {
            return Err("too large".to_owned());
        }
        Ok(bytes)
    } else {
        let path = source.strip_prefix("file://").unwrap_or(source);
        std::fs::read(path).map_err(|_| "file".to_owned())
    }
}

/// Total duration in milliseconds when the container reports it.
pub fn decoded_duration_ms(bytes: Vec<u8>) -> Result<Option<u64>, String> {
    let decoder = Decoder::new(Cursor::new(bytes)).map_err(|_| "decode".to_owned())?;
    Ok(decoder.total_duration().map(|d| d.as_millis() as u64))
}

impl RodioOutput {
    /// Spawns the audio thread. `on_event` is called from that thread.
    pub fn spawn(on_event: impl Fn(OutputEvent) + Send + 'static) -> Self {
        let (tx, rx) = mpsc::channel::<Command>();
        let loopback = tx.clone();
        let thread = thread::Builder::new()
            .name("muri-audio".into())
            .spawn(move || run(rx, loopback, on_event))
            .ok();
        RodioOutput {
            tx,
            generation: 0,
            thread,
        }
    }
}

impl Drop for RodioOutput {
    fn drop(&mut self) {
        let _ = self.tx.send(Command::Shutdown);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl AudioOutput for RodioOutput {
    fn set_volume(&mut self, percent: u8) -> bool {
        self.tx.send(Command::Volume(percent)).is_ok()
    }
    fn load(&mut self, source: &str, position_ms: u64, play: bool) {
        self.generation += 1;
        let _ = self.tx.send(Command::Load {
            generation: self.generation,
            source: source.to_owned(),
            position_ms,
            play,
        });
    }
    fn play(&mut self) {
        let _ = self.tx.send(Command::Play);
    }
    fn pause(&mut self) {
        let _ = self.tx.send(Command::Pause);
    }
    fn seek(&mut self, position_ms: u64) {
        let _ = self.tx.send(Command::Seek(position_ms));
    }
    fn stop(&mut self) {
        self.generation += 1; // anything still downloading is now stale
        let _ = self.tx.send(Command::Stop);
    }
}

struct Active {
    sink: Sink,
    ended_reported: bool,
}

fn run(rx: mpsc::Receiver<Command>, loopback: Sender<Command>, on_event: impl Fn(OutputEvent)) {
    // Created lazily: a machine without a sound device can still run the rest of the app.
    let mut stream: Option<OutputStream> = None;
    let mut handle = None;
    let mut active: Option<Active> = None;
    let mut gain = 1.0;
    let mut generation = 0u64;
    let mut pending: Option<(u64, bool)> = None; // (position, play) for the fetch in flight

    loop {
        match rx.recv_timeout(TICK) {
            Ok(Command::Shutdown) | Err(RecvTimeoutError::Disconnected) => return,
            Ok(Command::Load {
                generation: g,
                source,
                position_ms,
                play,
            }) => {
                generation = g;
                active = None;
                pending = Some((position_ms, play));
                on_event(OutputEvent::Buffering(true));
                let tx = loopback.clone();
                thread::spawn(move || {
                    let bytes = fetch_source(&source);
                    let _ = tx.send(Command::Fetched {
                        generation: g,
                        bytes,
                    });
                });
            }
            Ok(Command::Fetched {
                generation: g,
                bytes,
            }) => {
                if g != generation {
                    continue; // superseded by a newer load or a stop
                }
                on_event(OutputEvent::Buffering(false));
                let (position_ms, play) = pending.take().unwrap_or((0, false));
                let Ok(bytes) = bytes else {
                    on_event(OutputEvent::Error);
                    continue;
                };
                if handle.is_none() {
                    match OutputStream::try_default() {
                        Ok((s, h)) => {
                            stream = Some(s);
                            handle = Some(h);
                        }
                        Err(_) => {
                            on_event(OutputEvent::Error);
                            continue;
                        }
                    }
                }
                let Some(h) = handle.as_ref() else { continue };
                let Ok(decoder) = Decoder::new(Cursor::new(bytes)) else {
                    on_event(OutputEvent::Error);
                    continue;
                };
                if let Some(total) = decoder.total_duration() {
                    on_event(OutputEvent::Duration(total.as_millis() as u64));
                }
                let Ok(sink) = Sink::try_new(h) else {
                    on_event(OutputEvent::Error);
                    continue;
                };
                sink.pause();
                sink.set_volume(gain);
                sink.append(decoder);
                if position_ms > 0 {
                    let _ = sink.try_seek(Duration::from_millis(position_ms));
                }
                if play {
                    sink.play();
                }
                active = Some(Active {
                    sink,
                    ended_reported: false,
                });
            }
            Ok(Command::Volume(percent)) => {
                gain = f32::from(percent) / 100.0;
                if let Some(a) = &active {
                    a.sink.set_volume(gain);
                }
            }
            Ok(Command::Play) => {
                if let Some(a) = &active {
                    a.sink.play();
                } else if let Some((_, play)) = pending.as_mut() {
                    *play = true;
                }
            }
            Ok(Command::Pause) => {
                if let Some(a) = &active {
                    a.sink.pause();
                } else if let Some((_, play)) = pending.as_mut() {
                    *play = false;
                }
            }
            Ok(Command::Seek(ms)) => {
                if let Some(a) = &active {
                    let _ = a.sink.try_seek(Duration::from_millis(ms));
                } else if let Some((position, _)) = pending.as_mut() {
                    *position = ms;
                }
            }
            Ok(Command::Stop) => {
                generation += 1;
                pending = None;
                active = None;
            }
            Err(RecvTimeoutError::Timeout) => {}
        }
        if let Some(a) = active.as_mut() {
            if a.sink.empty() {
                if !a.ended_reported {
                    a.ended_reported = true;
                    on_event(OutputEvent::Ended);
                }
            } else if !a.sink.is_paused() {
                on_event(OutputEvent::Position(a.sink.get_pos().as_millis() as u64));
            }
        }
        let _ = &stream; // the stream must stay alive for as long as the loop runs
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 16-bit mono PCM WAV of silence, generated in memory.
    fn wav(ms: u32) -> Vec<u8> {
        let rate = 8000u32;
        let samples = rate * ms / 1000;
        let data_len = samples * 2;
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data_len).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes()); // PCM
        out.extend_from_slice(&1u16.to_le_bytes()); // mono
        out.extend_from_slice(&rate.to_le_bytes());
        out.extend_from_slice(&(rate * 2).to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data_len.to_le_bytes());
        out.resize(out.len() + data_len as usize, 0);
        out
    }

    #[test]
    fn decodes_a_wav_and_reports_its_duration() {
        assert_eq!(decoded_duration_ms(wav(1500)), Ok(Some(1500)));
    }

    #[test]
    fn garbage_is_a_decode_error_not_a_panic() {
        assert_eq!(
            decoded_duration_ms(vec![1, 2, 3, 4, 5]),
            Err("decode".to_owned())
        );
    }

    #[test]
    fn fetches_local_files_with_or_without_the_file_scheme() {
        let dir = std::env::temp_dir().join(format!("muri-output-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.wav");
        std::fs::write(&path, wav(100)).unwrap();
        let plain = fetch_source(path.to_str().unwrap()).unwrap();
        let uri = fetch_source(&format!("file://{}", path.display())).unwrap();
        assert_eq!(plain, uri);
        assert_eq!(
            fetch_source("/definitely/not/here.mp3"),
            Err("file".to_owned())
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn without_a_sound_device_a_load_reports_an_error_instead_of_hanging() {
        // The container has no ALSA device; a host with one would play silence and report an end instead.
        let (tx, rx) = mpsc::channel();
        let mut output = RodioOutput::spawn(move |event| {
            let _ = tx.send(event);
        });
        let dir = std::env::temp_dir().join(format!("muri-output-dev-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("s.wav");
        std::fs::write(&path, wav(200)).unwrap();
        output.load(path.to_str().unwrap(), 0, true);
        let mut seen = Vec::new();
        while let Ok(event) = rx.recv_timeout(Duration::from_secs(5)) {
            let terminal = matches!(event, OutputEvent::Error | OutputEvent::Ended);
            seen.push(event);
            if terminal {
                break;
            }
        }
        assert!(seen.contains(&OutputEvent::Buffering(true)));
        assert!(seen
            .iter()
            .any(|e| matches!(e, OutputEvent::Error | OutputEvent::Ended)));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
